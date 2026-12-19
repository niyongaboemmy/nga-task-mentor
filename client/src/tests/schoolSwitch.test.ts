import { describe, it, expect, vi, beforeEach } from "vitest";

/** School switching on the Task Mentor client (TENANT_SWITCHING_PLAN.md §4.2, §4.5, A.1). */

const sso = vi.hoisted(() => ({ beginSsoLogin: vi.fn() }));
vi.mock("../utils/ssoState", () => sso);
vi.mock("../utils/misLinks", () => ({ misHomeUrl: () => "https://mis.amashuri.com" }));

class MemoryStorage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return Array.from(this.m.keys())[i] ?? null;
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}
vi.stubGlobal("localStorage", new MemoryStorage());
vi.stubGlobal("sessionStorage", new MemoryStorage());

import {
  allowSwitchAttempt,
  followAmashuriSession,
  resignInUnderway,
  sessionReplacedDecision,
  sessionSidOf,
  isSchoolChangeError,
  misSwitchSchoolUrl,
  parseSchoolCookie,
  resetSchoolGuardForTests,
  runSchoolGuard,
  schoolGuardDecision,
  MAX_SWITCH_ATTEMPTS,
  SWITCH_WINDOW_MS,
} from "../tenancy/schoolGuard";
import { clearUnscopedPersonalKeys, identityFromToken, LEGACY_PERSONAL_PREFIXES, legacyKeyUid, reconcileStorageIdentity, storageKey } from "../tenancy/storageKey";

const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "");
const token = (claims: object) => `h.${b64(claims)}.s`;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  sso.beginSsoLogin.mockReset();
  resetSchoolGuardForTests();
  document.getElementById("tm-school-switch-overlay")?.remove();
});

describe("nga_school cookie", () => {
  it("parses <tid>.<sid> and refuses anything else", () => {
    expect(parseSchoolCookie("x=1; nga_school=2.abcdefgh12; y=2")).toEqual({ tid: 2, sid: "abcdefgh12" });
    expect(parseSchoolCookie("nga_school=2%2EabcdefghIJ")).toEqual({ tid: 2, sid: "abcdefghIJ" });
    expect(parseSchoolCookie("nga_school=0.abcdefgh12")).toBeNull();
    expect(parseSchoolCookie("nga_school=2.short")).toBeNull();
    expect(parseSchoolCookie("other=2.abcdefgh12")).toBeNull();
    expect(parseSchoolCookie("")).toBeNull();
  });

  it("only a different school with a session present means switch (A.1)", () => {
    expect(schoolGuardDecision({ tid: 2, sid: "abcdefgh12" }, 1)).toBe("switch");
    expect(schoolGuardDecision({ tid: 1, sid: "abcdefgh12" }, 1)).toBe("ok");
    expect(schoolGuardDecision(null, 1)).toBe("ok"); // MIS not used in this browser
    expect(schoolGuardDecision({ tid: 2, sid: "abcdefgh12" }, null)).toBe("ok"); // no session
  });
});

describe("API answers that mean 'another school'", () => {
  it("are 401 TENANT_MISMATCH/UNKNOWN and 409 SCHOOL_CHANGED only", () => {
    expect(isSchoolChangeError({ response: { status: 401, data: { code: "TENANT_MISMATCH" } } })).toBe(true);
    expect(isSchoolChangeError({ response: { status: 401, data: { code: "TENANT_UNKNOWN" } } })).toBe(true);
    expect(isSchoolChangeError({ response: { status: 409, data: { code: "SCHOOL_CHANGED" } } })).toBe(true);
    expect(isSchoolChangeError({ response: { status: 401, data: { code: "TOKEN_EXPIRED" } } })).toBe(false);
    expect(isSchoolChangeError({ response: { status: 403, data: { code: "PASSWORD_REQUIRED" } } })).toBe(false);
    expect(isSchoolChangeError(new Error("Network Error"))).toBe(false);
  });
});

describe("loop guard", () => {
  it("allows 3 re-sign-ins per 2 minutes", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < MAX_SWITCH_ATTEMPTS; i++) expect(allowSwitchAttempt(t0 + i, localStorage)).toBe(true);
    expect(allowSwitchAttempt(t0 + 10, localStorage)).toBe(false);
    expect(allowSwitchAttempt(t0 + SWITCH_WINDOW_MS + 5, localStorage)).toBe(true);
  });
});

describe("the guard on a page", () => {
  it("re-signs in (overlay, session dropped, MIS SSO) when the cookie names another school", () => {
    localStorage.setItem("tm_auth_token", token({ id: 7, tid: 1 }));
    localStorage.setItem("misToken", "m.t.k");
    Object.defineProperty(document, "cookie", { configurable: true, get: () => "nga_school=2.abcdefgh12" });
    window.history.replaceState({}, "", "/dashboard");
    expect(runSchoolGuard()).toBe("switch");
    expect(localStorage.getItem("tm_auth_token")).toBeNull();
    expect(localStorage.getItem("misToken")).toBeNull();
    expect(sso.beginSsoLogin).toHaveBeenCalledTimes(1);
    expect(document.getElementById("tm-school-switch-overlay")?.textContent).toMatch(/Switching to your other school/);
  });

  it("does nothing for the same school, and never runs on the sign-in pages", () => {
    localStorage.setItem("tm_auth_token", token({ id: 7, tid: 2 }));
    Object.defineProperty(document, "cookie", { configurable: true, get: () => "nga_school=2.abcdefgh12" });
    window.history.replaceState({}, "", "/dashboard");
    expect(runSchoolGuard()).toBe("ok");
    Object.defineProperty(document, "cookie", { configurable: true, get: () => "nga_school=3.abcdefgh12" });
    window.history.replaceState({}, "", "/auth/callback");
    expect(runSchoolGuard()).toBe("ok");
    expect(sso.beginSsoLogin).not.toHaveBeenCalled();
    expect(localStorage.getItem("tm_auth_token")).not.toBeNull();
  });

  it("the switch link goes to MIS and comes back through the SSO entry", () => {
    const url = new URL(misSwitchSchoolUrl());
    expect(url.origin + url.pathname).toBe("https://mis.amashuri.com/switch-school");
    expect(url.searchParams.get("return")).toMatch(/\/login\?sso=1$/);
  });
});

describe("following the Amashuri session after a 401", () => {
  const SID_A = "adminSid0001";
  const SID_B = "actingSid002";
  const signedIn = (sid: string | undefined, misSid?: string) => {
    localStorage.setItem("tm_auth_token", token({ id: 5, tid: 1, ...(sid ? { sid } : {}) }));
    if (misSid) localStorage.setItem("misToken", token({ userId: 9, sid: misSid }));
  };
  const cookie = (v: string) => {
    Object.defineProperty(document, "cookie", { configurable: true, get: () => v });
    window.history.replaceState({}, "", "/dashboard");
    return { mockRestore: () => undefined };
  };

  it("reads the session's sid from its token, else from the MIS token it carries", () => {
    expect(sessionSidOf(token({ id: 5, sid: SID_A }), token({ sid: SID_B }))).toBe(SID_A);
    expect(sessionSidOf(token({ id: 5 }), token({ sid: SID_B }))).toBe(SID_B);
    expect(sessionSidOf(token({ id: 5, sid: "x" }), null)).toBeNull();
    expect(sessionSidOf(null, null)).toBeNull();
  });

  it("only another sid, with both known, means the browser session was replaced", () => {
    expect(sessionReplacedDecision({ tid: 1, sid: SID_B }, SID_A)).toBe(true);
    expect(sessionReplacedDecision({ tid: 1, sid: SID_A }, SID_A)).toBe(false);
    expect(sessionReplacedDecision(null, SID_A)).toBe(false); // signed out of Amashuri
    expect(sessionReplacedDecision({ tid: 1, sid: SID_B }, null)).toBe(false); // an old session without sid
  });

  it("signs in again by itself when an administrator started 'Sign in as this user'", () => {
    signedIn(SID_A);
    const spy = cookie(`nga_school=1.${SID_B}`);
    expect(followAmashuriSession("401 SESSION_ENDED")).toBe(true);
    expect(sso.beginSsoLogin).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("tm_auth_token")).toBeNull();
    expect(document.getElementById("tm-school-switch-overlay")?.textContent).toContain("Signing you in");
    expect(resignInUnderway()).toBe(true);
    // A second refused request while leaving does not start a second sign-in.
    expect(followAmashuriSession("401")).toBe(true);
    expect(sso.beginSsoLogin).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("uses the MIS token's sid for a session whose own token has none", () => {
    signedIn(undefined, SID_A);
    const spy = cookie(`nga_school=1.${SID_B}`);
    expect(followAmashuriSession("401")).toBe(true);
    expect(sso.beginSsoLogin).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("leaves a real sign-out alone: no cookie, the same session, or no known sid", () => {
    signedIn(SID_A);
    let spy = cookie("other=1");
    expect(followAmashuriSession("401")).toBe(false);
    spy.mockRestore();
    spy = cookie(`nga_school=1.${SID_A}`);
    expect(followAmashuriSession("401")).toBe(false);
    spy.mockRestore();
    localStorage.clear();
    signedIn(undefined);
    spy = cookie(`nga_school=1.${SID_B}`);
    expect(followAmashuriSession("401")).toBe(false);
    spy.mockRestore();
    expect(sso.beginSsoLogin).not.toHaveBeenCalled();
    expect(localStorage.getItem("tm_auth_token")).not.toBeNull();
    expect(resignInUnderway()).toBe(false);
  });

  it("never runs on the sign-in pages, and stops after 3 tries in 2 minutes", () => {
    signedIn(SID_A);
    const spy = cookie(`nga_school=1.${SID_B}`);
    window.history.replaceState({}, "", "/sso/callback");
    expect(followAmashuriSession("401")).toBe(false);
    window.history.replaceState({}, "", "/dashboard");
    for (let i = 0; i < MAX_SWITCH_ATTEMPTS; i++) {
      resetSchoolGuardForTests();
      signedIn(SID_A);
      expect(followAmashuriSession("401")).toBe(true);
    }
    expect(sso.beginSsoLogin).toHaveBeenCalledTimes(MAX_SWITCH_ATTEMPTS);
    resetSchoolGuardForTests();
    signedIn(SID_A);
    expect(followAmashuriSession("401")).toBe(true); // handled: the normal sign-in page
    expect(sso.beginSsoLogin).toHaveBeenCalledTimes(MAX_SWITCH_ATTEMPTS);
    expect(localStorage.getItem("tm_auth_token")).toBeNull();
    spy.mockRestore();
  });
});

describe("storage keyed by school and person", () => {
  it("keys drafts by tid + uid; a token without tid is school 1", () => {
    expect(storageKey("quiz_5_answers", { tid: 2, uid: 7 })).toBe("quiz_5_answers.t2.u7");
    expect(identityFromToken(token({ id: 7 }))).toEqual({ tid: 1, uid: 7 });
    expect(identityFromToken("garbage")).toBeNull();
    expect(storageKey("quiz_5_answers", null)).toBe("quiz_5_answers.anon");
  });

  it("WEB-ISO-3: drops old unscoped drafts on the first sign-in instead of handing them to whoever signs in first", () => {
    localStorage.setItem("quiz_5_answers", "[1]");
    localStorage.setItem("tm:marks-draft:9", "{}");
    localStorage.setItem("theme", "dark"); // not personal: kept
    expect(reconcileStorageIdentity({ tid: 2, uid: 7 }, localStorage)).toBe("first");
    expect(localStorage.getItem("quiz_5_answers")).toBeNull();
    expect(localStorage.getItem("quiz_5_answers.t2.u7")).toBeNull(); // not adopted
    expect(localStorage.getItem("tm:marks-draft:9")).toBeNull();
    expect(localStorage.getItem("tm:marks-draft:9.t2.u7")).toBeNull();
    expect(reconcileStorageIdentity({ tid: 2, uid: 7 }, localStorage)).toBe("same");
    localStorage.setItem("quiz_6_answers", "[2]"); // written unscoped by an old tab
    localStorage.setItem("quiz_5_answers.t2.u7", "[3]");
    expect(reconcileStorageIdentity({ tid: 1, uid: 7 }, localStorage)).toBe("changed");
    expect(localStorage.getItem("quiz_6_answers")).toBeNull();
    expect(localStorage.getItem("quiz_5_answers.t2.u7")).toBe("[3]"); // school 2's scoped draft stays for school 2
    expect(localStorage.getItem("theme")).toBe("dark");
  });

  it("WEB-ISO-3: a legacy key that names the same user (school 1) is the only one adopted", () => {
    expect(legacyKeyUid("tm.grading.snippets.u7")).toBe(7);
    expect(legacyKeyUid("quiz_5_answers")).toBeNull();
    localStorage.setItem("tm.grading.snippets.u7", "[\"mine\"]");
    localStorage.setItem("tm.grading.snippets.u8", "[\"theirs\"]");
    expect(reconcileStorageIdentity({ tid: 1, uid: 7 }, localStorage)).toBe("first");
    expect(localStorage.getItem("tm.grading.snippets.u7.t1.u7")).toBe("[\"mine\"]");
    expect(localStorage.getItem("tm.grading.snippets.u8.t1.u7")).toBeNull();
    expect(localStorage.getItem("tm.grading.snippets.u7")).toBeNull();
    expect(localStorage.getItem("tm.grading.snippets.u8")).toBeNull();
    // Same uid in another school: not adopted (legacy keys predate tenancy = school 1).
    localStorage.clear();
    localStorage.setItem("tm.grading.snippets.u7", "[\"mine\"]");
    expect(reconcileStorageIdentity({ tid: 2, uid: 7 }, localStorage)).toBe("first");
    expect(localStorage.getItem("tm.grading.snippets.u7.t2.u7")).toBeNull();
  });

  it("TM-ISO-6: playground drafts, run cases, countdowns and AI generator prefs are personal keys", () => {
    for (const k of ["tm.playground.python", "tm.grading.runCases.quiz.4.9", "countdown_2026-12-01", "tm.aiGenerator.prefs.v1"]) {
      expect(LEGACY_PERSONAL_PREFIXES.some((p) => k.startsWith(p))).toBe(true);
      localStorage.setItem(k, "x");
      localStorage.setItem(storageKey(k, { tid: 2, uid: 7 }), "y");
    }
    clearUnscopedPersonalKeys(localStorage);
    for (const k of ["tm.playground.python", "tm.grading.runCases.quiz.4.9", "countdown_2026-12-01", "tm.aiGenerator.prefs.v1"]) {
      expect(localStorage.getItem(k)).toBeNull();
      expect(localStorage.getItem(`${k}.t2.u7`)).toBe("y");
    }
  });

  it("clearUnscopedPersonalKeys leaves scoped keys alone", () => {
    localStorage.setItem("tm.rank.ack", "1");
    localStorage.setItem("tm.rank.ack.t2.u7", "1");
    localStorage.setItem("quiz_1_answers.anon", "[]");
    clearUnscopedPersonalKeys(localStorage);
    expect(localStorage.getItem("tm.rank.ack")).toBeNull();
    expect(localStorage.getItem("quiz_1_answers.anon")).toBeNull();
    expect(localStorage.getItem("tm.rank.ack.t2.u7")).toBe("1");
  });
});
