import crypto from "crypto";
import { Op } from "sequelize";
import { Permission, Role, RolePermission, User } from "../models";
import { signTokenFor } from "./testApp";

/**
 * Shared fixtures for the Report Card Studio API specs
 * (reportCardStudio*.spec.ts). Everything here is invented: no real learner
 * or staff names, ids or phone numbers (names come from the Studio presets).
 *
 *  - roles with exactly the permissions a spec needs, and users holding them;
 *  - an in-memory MIS (class groups, teacher assignments, rosters) answered
 *    through a mocked axios.get;
 *  - cleanup of everything created.
 */

export const RUN = crypto.randomBytes(3).toString("hex");
export const MIS_HEADER = { "x-mis-token": "test-mis-token" };

const createdRoles: number[] = [];
const createdUsers: number[] = [];

export async function mkRole(tag: string, perms: string[]): Promise<Role> {
  const role = await Role.create({ name: `RCS ${tag} ${RUN}`, description: "Report Card Studio spec", is_system: false } as any);
  createdRoles.push(role.id);
  if (perms.length) {
    const rows = await Permission.findAll({ where: { key: { [Op.in]: perms } } });
    const missing = perms.filter((p) => !rows.some((r) => r.key === p));
    if (missing.length) throw new Error(`Permissions missing from the test DB: ${missing.join(", ")} (apply the Studio migration)`);
    for (const p of rows) await RolePermission.create({ role_id: role.id, permission_id: p.id } as any);
  }
  return role;
}

export interface StudioUser {
  user: User;
  token: string;
  misId: number;
}

let misSeq = 0;
export async function mkUser(first: string, last: string, perms: string[], extra: Record<string, unknown> = {}): Promise<StudioUser> {
  const role = await mkRole(`${first} ${last}`, perms);
  const misId = 7_300_000 + Math.floor(Math.random() * 600_000) + misSeq++;
  const user = await User.create({
    first_name: first,
    last_name: last,
    email: `rcs.${first}.${last}.${RUN}.${misSeq}@local.test`.toLowerCase().replace(/\s+/g, ""),
    password: "MIS_AUTH",
    role: "instructor",
    role_id: role.id,
    mis_user_id: misId,
    ...extra,
  } as any);
  createdUsers.push(user.id);
  return { user, token: signTokenFor(user.id), misId };
}

export async function cleanupUsers(): Promise<void> {
  if (createdUsers.length) await User.destroy({ where: { id: { [Op.in]: createdUsers } } });
  if (createdRoles.length) {
    await RolePermission.destroy({ where: { role_id: { [Op.in]: createdRoles } } });
    await Role.destroy({ where: { id: { [Op.in]: createdRoles } } });
  }
}

// ─── in-memory MIS ───────────────────────────────────────────────────────────

export interface MisClassGroup {
  class_group_id: number;
  name: string;
  grade_id: number;
  grade_name: string;
  program_id: number;
  program_name: string;
}
export interface MisStudent {
  user_id: number;
  first_name: string;
  last_name: string;
  registration_number: string;
  gender?: string;
}
export interface MisAssignment {
  subject_id: number;
  class_group_id: number;
  user_id: number;
  teacher_name: string;
}

export interface MisWorld {
  yearName: string;
  termName: string;
  groups: MisClassGroup[];
  students: Record<number, MisStudent[]>;
  assignments: MisAssignment[];
  subjects: Array<{ id: number; name: string; code: string }>;
}

/** An axios.get mock answering the MIS endpoints the Studio reads. */
export function misGet(world: MisWorld) {
  return async (url: string) => {
    const u = String(url);
    const ok = (data: any) => ({ data: { success: true, data } });
    if (u.endsWith("/users/me")) {
      return ok({
        currentAcademicYear: { academic_year_id: 77, name: world.yearName },
        currentAcademicTerms: [{ academic_term_id: 5, name: world.termName, is_current: true }],
      });
    }
    if (u.endsWith("/academics/years")) return ok([{ academic_year_id: 77, id: 77, name: world.yearName }]);
    if (u.endsWith("/academics/terms")) return ok([{ academic_term_id: 5, id: 5, name: world.termName }]);
    if (u.endsWith("/academics/class-groups")) return ok(world.groups);
    if (u.endsWith("/academics/teacher-assignments")) return ok(world.assignments.map((a) => ({ ...a, academic_year_id: 77 })));
    const roster = /\/academics\/class-groups\/(\d+)\/students$/.exec(u);
    if (roster) return ok((world.students[Number(roster[1])] ?? []).map((s) => ({ ...s, status: "active" })));
    if (u.endsWith("/academics/subjects")) return ok(world.subjects);
    const subjTerm = /\/academics\/subjects\/(\d+)\/terms\//.exec(u);
    if (subjTerm) return ok(Object.values(world.students).flat().map((s) => ({ id: s.user_id, status: "active" })));
    if (u.includes("/enrolled-subjects")) return ok(world.subjects.map((s) => ({ subject_id: s.id, subject_name: s.name })));
    throw Object.assign(new Error(`unmocked ${u}`), { response: { status: 404 } });
  };
}

// ─── images ──────────────────────────────────────────────────────────────────

/** A real 1x1 PNG (optionally made unique by a tEXt chunk-free trailing byte change in the pixel). */
export function png(seed = 0, width = 1, height = 1): Buffer {
  const { PNG } = require("pngjs");
  const img = new PNG({ width, height });
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = seed & 0xff;
    img.data[i + 1] = (seed >> 8) & 0xff;
    img.data[i + 2] = 200;
    img.data[i + 3] = 255;
  }
  return PNG.sync.write(img);
}

/** The header of a JPEG with a SOF0 frame of width x height (enough for type + size sniffing). */
export function jpeg(width = 2, height = 2): Buffer {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xd9, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
}

/** A lossless WebP (VP8L) header of width x height. */
export function webp(width = 3, height = 2): Buffer {
  const b = Buffer.alloc(30);
  b.write("RIFF", 0, "ascii");
  b.writeUInt32LE(22, 4);
  b.write("WEBP", 8, "ascii");
  b.write("VP8L", 12, "ascii");
  b.writeUInt32LE(10, 16);
  b[20] = 0x2f;
  b.writeUInt32LE(((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14), 21);
  return b;
}
