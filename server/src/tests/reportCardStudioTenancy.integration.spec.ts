import "reflect-metadata";
import crypto from "crypto";
import http from "http";
import request from "supertest";
import axios from "axios";
import { Op, QueryTypes } from "sequelize";
import { buildTestApp, ensureModelsRegistered } from "./testApp";
import { sequelize } from "../config/database";
import { Permission, ReportCard, Role, RolePermission, User } from "../models";
import {
  ReportCardAsset,
  ReportCardBrand,
  ReportCardNotification,
  ReportCardTemplate,
  ReportCardTemplateAudit,
  ReportCardTemplateBinding,
  ReportCardTemplateVersion,
} from "../models/ReportCardTemplate.models";
import { AppSetting } from "../models/AiSettings.model";
import { clearStudioFlagCache, STUDIO_FLAG_KEY } from "../services/reportCardTemplates/flags";
import { clearResolutionCaches } from "../services/reportCardTemplates/resolve";
import { invalidateBrand } from "../services/reportCardTemplates/brand";
import { fixedRegistry, setTenantRegistryForTests } from "../tenancy/registry";
import { provisionTenant, tenantDatabaseExists } from "../tenancy/provision";
import { dbNameFor } from "../tenancy/config";
import { signSessionToken } from "../utils/sessionToken";
import { primaryTenantCtx, runWithTenant, type TenantCtx } from "../vendor/nga-tenancy";
import { generateVerificationCode } from "../vendor/report-card-engine";
import { MIS_HEADER, misGet, png, type MisWorld } from "./reportCardStudioFixtures";

/**
 * Report Card Studio tenant scoping (TESTING_HANDOVER 2.6, 3.10, 11.4):
 * two school databases (DB_NAME = school 1, `${DB_NAME}_t2` = school 2,
 * provisioned here when missing and dropped again afterwards). Templates,
 * versions, bindings, brand, assets, the feature flag and verification
 * codes of one school are never readable from the other.
 * Runs only against a test database (never taskmentor_dev).
 */

jest.setTimeout(120_000);

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn() } };
});
const stored = new Map<string, Buffer>();
jest.mock("../utils/fileServer", () => ({
  __esModule: true,
  default: {
    uploadFile: jest.fn(async (buf: Buffer, path: string) => void stored.set(path, buf)),
    downloadToBuffer: jest.fn(async (path: string) => {
      const b = stored.get(path);
      if (!b) throw new Error("missing");
      return b;
    }),
    fileExists: jest.fn(async (p: string) => stored.has(p)),
    deleteFile: jest.fn(async (p: string) => void stored.delete(p)),
  },
}));

const safe = /test/i.test(process.env.DB_NAME || "") && process.env.DB_NAME !== "taskmentor_dev";
const d = safe ? describe : describe.skip;

const RUN = crypto.randomBytes(3).toString("hex");
const T1 = primaryTenantCtx();
const T2: TenantCtx = { ...T1, tid: 2, slug: "hillside-two", name: "Hillside Two", isPrimary: false, pkg: "starter" };
const inT = <R>(t: TenantCtx, fn: () => Promise<R>) => runWithTenant(t, fn);
const CG = 960_000 + Math.floor(Math.random() * 9_000);
const world: MisWorld = {
  yearName: `RCS T ${RUN}`,
  termName: "Term 1",
  groups: [{ class_group_id: CG, name: `Hillside T ${RUN}`, grade_id: 65_001, grade_name: "S2", program_id: 66_001, program_name: "Ordinary" }],
  students: {},
  assignments: [],
  subjects: [],
};

interface Made {
  t: TenantCtx;
  userId: number;
  roleId: number;
  token: string;
}
const made: Made[] = [];
async function manager(t: TenantCtx, first: string): Promise<Made> {
  return inT(t, async () => {
    const role = await Role.create({ name: `RCS tenancy ${first} ${RUN}`, description: "spec", is_system: false } as any);
    const perms = await Permission.findAll({ where: { key: { [Op.in]: ["REPORT_CARD_TEMPLATES_MANAGE", "REPORT_CARDS_APPROVE"] } } });
    expect(perms).toHaveLength(2);
    for (const p of perms) await RolePermission.create({ role_id: role.id, permission_id: p.id } as any);
    const u = await User.create({ first_name: first, last_name: "Keza", email: `rcs.t${t.tid}.${first}.${RUN}@local.test`.toLowerCase(), password: "MIS_AUTH", role: "admin", role_id: role.id } as any);
    const m = { t, userId: u.id, roleId: role.id, token: signSessionToken({ id: u.id, role: "admin", tid: t.tid }) };
    made.push(m);
    return m;
  });
}

d("Report Card Studio tenant scoping", () => {
  let app: ReturnType<typeof buildTestApp>;
  let srv: http.Server;
  let m1: Made;
  let m2: Made;
  let t2Existed = true;
  let templateId: number;
  let assetUrl: string;
  let assetId: number;
  const flagBefore: Record<number, string | null> = {};
  const brandBefore: Record<number, any> = {};
  const as = (m: Made, r: request.Test) => r.set("Authorization", `Bearer ${m.token}`).set(MIS_HEADER);

  beforeAll(async () => {
    process.env.NGA_MIS_BASE_URL = process.env.NGA_MIS_BASE_URL || "http://mis.test/api";
    (axios.get as jest.Mock).mockImplementation(misGet(world));
    await ensureModelsRegistered();
    setTenantRegistryForTests(fixedRegistry([T1, T2]));
    t2Existed = await tenantDatabaseExists(2);
    await provisionTenant(T2);
    app = buildTestApp();
    // Listen on 127.0.0.1 ourselves: supertest's own listen(0) binds every interface and then
    // dials 127.0.0.1, which reached other local servers on a shared port (foreign 401/404s).
    srv = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    for (const t of [T1, T2]) {
      await inT(t, async () => {
        flagBefore[t.tid] = (await AppSetting.findByPk(STUDIO_FLAG_KEY))?.value ?? null;
        brandBefore[t.tid] = (await ReportCardBrand.findByPk(1))?.get({ plain: true }) ?? null;
      });
    }
    // School 1 on, school 2 off.
    await inT(T1, () => AppSetting.upsert({ key: STUDIO_FLAG_KEY, value: "true", updated_at: new Date() } as any));
    await inT(T2, () => AppSetting.upsert({ key: STUDIO_FLAG_KEY, value: "false", updated_at: new Date() } as any));
    clearStudioFlagCache();
    clearResolutionCaches();
    m1 = await manager(T1, "Amani");
    m2 = await manager(T2, "Teta");
  });

  afterAll(async () => {
    for (const t of [T1, T2]) {
      await inT(t, async () => {
        const mine = made.filter((m) => m.t.tid === t.tid);
        const ids = (await ReportCardTemplate.findAll({ where: { name: { [Op.like]: `% ${RUN}` } }, paranoid: false })).map((x) => x.id);
        if (ids.length) {
          await ReportCardTemplateBinding.destroy({ where: { template_id: ids } });
          await ReportCardTemplateVersion.destroy({ where: { template_id: ids } });
          await ReportCardTemplate.destroy({ where: { id: ids }, force: true });
        }
        const users = mine.map((m) => m.userId);
        if (users.length) {
          await ReportCardTemplateAudit.destroy({ where: { actor_id: users } });
          await ReportCardNotification.destroy({ where: { user_id: users } });
          await ReportCardAsset.destroy({ where: { created_by: users }, force: true });
          await User.destroy({ where: { id: users } });
          await RolePermission.destroy({ where: { role_id: mine.map((m) => m.roleId) } });
          await Role.destroy({ where: { id: mine.map((m) => m.roleId) } });
        }
        await ReportCardBrand.destroy({ where: { id: 1 } });
        if (brandBefore[t.tid]) await ReportCardBrand.create(brandBefore[t.tid]);
        if (flagBefore[t.tid] == null) await AppSetting.destroy({ where: { key: STUDIO_FLAG_KEY } });
        else await AppSetting.upsert({ key: STUDIO_FLAG_KEY, value: flagBefore[t.tid], updated_at: new Date() } as any);
      });
    }
    // A school-2 database this spec created goes again.
    if (!t2Existed) await sequelize.query(`DROP DATABASE IF EXISTS \`${dbNameFor(2)}\``, { type: QueryTypes.RAW });
    clearStudioFlagCache();
    invalidateBrand();
    setTenantRegistryForTests(null);
    await new Promise((r) => srv?.close(r));
    await sequelize.close();
  });

  it("the feature flag is per school: school 2 answers FEATURE_DISABLED while school 1 is on", async () => {
    expect((await as(m1, request(srv).get("/api/report-card-templates/"))).status).toBe(200);
    const off = await as(m2, request(srv).get("/api/report-card-templates/"));
    expect(off.status).toBe(404);
    expect(off.body.code).toBe("FEATURE_DISABLED");
    expect((await as(m2, request(srv).get("/api/report-card-templates/flags"))).body.studio_enabled).toBe(false);
    const on = await as(m2, request(srv).put("/api/report-card-templates/flags")).send({ studio_enabled: true });
    expect(on.body).toEqual({ studio_enabled: true, previous: false });
    expect((await as(m1, request(srv).get("/api/report-card-templates/flags"))).body.studio_enabled).toBe(true);
  });

  it("a template, its versions and bindings of school 1 are invisible to school 2", async () => {
    const c = await as(m1, request(srv).post("/api/report-card-templates/")).send({ from: "preset:normal", name: `School one card ${RUN}` });
    expect(c.status).toBe(201);
    templateId = c.body.id;
    expect((await as(m1, request(srv).put(`/api/report-card-templates/${templateId}/bindings`)).send([{ scope: "class_group", scope_id: CG, card_kind: "any" }])).status).toBe(200);
    expect((await as(m1, request(srv).post(`/api/report-card-templates/${templateId}/publish`)).send({})).status).toBe(200);

    // Make sure school 2 has no row with this id of its own (ids are per database).
    const clash = await inT(T2, () => ReportCardTemplate.findByPk(templateId, { paranoid: false }));
    if (!clash) {
      for (const path of ["", "/versions", "/versions/1", "/sample"]) {
        const res = await as(m2, request(srv).get(`/api/report-card-templates/${templateId}${path}`));
        expect(res.status).toBe(404);
      }
      expect((await as(m2, request(srv).post(`/api/report-card-templates/${templateId}/publish`)).send({})).status).toBe(404);
      expect((await as(m2, request(srv).put(`/api/report-card-templates/${templateId}/bindings`)).send([])).status).toBe(404);
      expect((await as(m2, request(srv).post(`/api/report-card-templates/${templateId}/archive`)).send({})).status).toBe(404);
    }
    const list2 = await as(m2, request(srv).get("/api/report-card-templates/?archived=1"));
    expect(list2.body.templates.some((t: any) => t.name === `School one card ${RUN}`)).toBe(false);
    // Resolution caches are per school: school 1's binding never resolves for school 2.
    const r1 = await as(m1, request(srv).get(`/api/report-card-templates/resolve?class_group_id=${CG}`));
    expect(r1.body.template.template_id).toBe(templateId);
    const r2 = await as(m2, request(srv).get(`/api/report-card-templates/resolve?class_group_id=${CG}`));
    expect(r2.body.template).toBeNull();
    expect(r2.body.legacy).toBe(true);
  });

  it("the brand kit is per school", async () => {
    const b1 = await as(m1, request(srv).get("/api/report-card-templates/brand"));
    const saved = await as(m1, request(srv).patch("/api/report-card-templates/brand")).set("If-Match", b1.body.etag ?? "").send({ theme: { accent: "#1E3A8A" }, merge: true });
    expect(saved.status).toBe(200);
    const b2 = await as(m2, request(srv).get("/api/report-card-templates/brand"));
    expect(b2.body.theme.accent).not.toBe("#1E3A8A");
  });

  it("a signed asset URL of school 1 does not open with school 2's tid; school 2 cannot delete it by id", async () => {
    const up = await as(m1, request(srv).post("/api/report-card-templates/assets")).field("kind", "logo").attach("file", png(4242, 2, 2), "logo.png");
    expect(up.status).toBe(201);
    assetUrl = up.body.asset.url;
    assetId = up.body.asset.id;
    expect(assetUrl).toContain("tid=1");
    expect((await request(srv).get(assetUrl)).status).toBe(200);
    const other = await request(srv).get(assetUrl.replace("tid=1", "tid=2"));
    expect(other.status).toBe(403);
    expect(other.body.code).toBe("FORBIDDEN");
    const clash = await inT(T2, () => ReportCardAsset.findByPk(assetId, { paranoid: false }));
    if (!clash) {
      expect((await as(m2, request(srv).delete(`/api/report-card-templates/assets/${assetId}`))).status).toBe(404);
      expect((await as(m2, request(srv).get(`/api/report-card-templates/assets/${assetId}`))).status).toBe(404);
    }
  });

  it("a verification code of school 1 is not found through school 2", async () => {
    const code = generateVerificationCode((n) => crypto.randomBytes(n));
    const card = await inT(T1, () => ReportCard.create({ student_id: 7_960_001, term: "Term 1", academic_year: world.yearName, status: "published", class_group_id: CG, class_name: "x" } as any));
    try {
      await inT(T1, () =>
        sequelize.query(
          `INSERT INTO report_card_snapshots (report_card_id, version, payload, approved_at, backfilled, created_at, updated_at, verification_code)
           VALUES (:id, 1, :p, NOW(), 0, NOW(), NOW(), :code)`,
          { replacements: { id: card.id, p: JSON.stringify({ student: { name: "Amani Keza" }, card: { term: "Term 1", academic_year: world.yearName } }), code } },
        ),
      );
      expect((await request(srv).get(`/api/report-card-verify/${code}?tid=1`)).body.status).toBe("valid");
      const two = await request(srv).get(`/api/report-card-verify/${code}?tid=2`);
      expect(two.status).toBe(404);
      expect(two.body.code).toBe("NOT_FOUND");
    } finally {
      await inT(T1, async () => {
        await sequelize.query("DELETE FROM report_card_snapshots WHERE report_card_id = :id", { replacements: { id: card.id } });
        await card.destroy();
      });
    }
  });
});
