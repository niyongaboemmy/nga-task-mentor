import { guardMarks } from "../services/marksHold";
import { Request, Response, NextFunction } from "express";
import { verifyDbStepUpToken, verifySessionToken } from "../utils/sessionToken";
import { User } from "../models/User.model";
import { Role } from "../models/Role.model";
import { Permission } from "../models/Permission.model";
import { accessMode } from "../access/mode";
import { canManageAssignment } from "../utils/ownership";
import { issuedBeforeRevocation } from "../utils/ssoLogout";
import { getRevokedAt } from "../services/sessionRevocation";
import {
  applyEnforcedPermissions,
  denyResponse,
  shadowCompareGuard,
} from "../access/policy";
import "../tenancy/expressContext";
import "../tenancy/misHttp";
import {
  enterTenant,
  misTokenMismatch,
  misTokenSid,
  requestMisToken,
  resolveTenant,
  sendTenantGate,
  sendTenantMismatch,
  tidOfClaims,
} from "../tenancy/request";

declare global {
  namespace Express {
    interface Request {
      user?: any;
    }
  }
}

interface JwtPayload {
  id: number;
  role: string;
  /** Tenant (school) id, copied from the MIS SSO token at sign-in. Absent on legacy tokens. */
  tid?: number;
  termId?: number; // Add termId to payload interface
  academicYearId?: number;
  /** MIS browser session id this sign-in came from (plan Appendix A.2). */
  sid?: string;
  iat: number;
  exp: number;
}

// Protect routes
export const protect = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    let token;

    // Check for token in Authorization header
    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer")
    ) {
      token = req.headers.authorization.split(" ")[1];
    } else if (req.cookies && req.cookies.tm_auth_token) {
      // Check for token in cookies
      token = req.cookies.tm_auth_token;
    }

    // Make sure token exists and is not a placeholder
    if (
      !token ||
      token === "none" ||
      token === "null" ||
      token === "undefined"
    ) {
      console.log(
        "❌ No token found in request or token is placeholder:",
        token,
      );
      return res.status(401).json({
        success: false,
        message: "Not authorized to access this route",
      });
    }

    let decoded: JwtPayload;
    try {
      // Verify token
      console.log("✅ Verifying token...");
      // Sessions only (TM-ISO-1/2): a DB step-up token, or any other token
      // typed for another purpose, is never a session -- even when it was
      // signed with the same key in an older release.
      decoded = verifySessionToken(token) as JwtPayload;
      console.log("✅ Token verified successfully for user ID:", decoded.id);
    } catch (error: any) {
      console.error(
        `❌ Token verification error for token: "${token.substring(0, 10)}..."`,
        error.message,
      );
      return res.status(401).json({
        success: false,
        message: "Not authorized to access this route",
      });
    }

    // Tenancy (CONTRACT.md §6): the session's tenant gates the request, and
    // an MIS token from another tenant ends it. Everything below -- the user
    // lookup included -- runs in that tenant's database.
    const gate = await resolveTenant(tidOfClaims(decoded));
    if (!gate.ok) return sendTenantGate(res, gate);
    if (misTokenMismatch(req, gate.tenant.tid)) return sendTenantMismatch(res);

    return enterTenant(req, gate.tenant, async () => {
    try {

      // Get user from the token, along with its role's resolved permissions
      const user = await User.findByPk(decoded.id, {
        include: [{ model: Role, include: [Permission] }],
      });

      if (!user) {
        console.log("❌ User not found for ID:", decoded.id);
        return res
          .status(401)
          .json({ success: false, message: "User not found" });
      }

      // Single sign-out: this person signed out of NGA MIS after this token
      // was issued (back-channel logout) -- the session is over everywhere.
      // A logout for one MIS session (`sid`, e.g. a school switch) only ends
      // sessions built from it; the sid is in the token, else in the MIS token.
      const sid = decoded.sid ?? misTokenSid(requestMisToken(req));
      if (issuedBeforeRevocation(decoded.iat, await getRevokedAt(user.id, sid))) {
        return res.status(401).json({
          success: false,
          code: "SESSION_ENDED",
          message: "You signed out of NGA. Please sign in again.",
        });
      }

      const permissionKeys = (user.roleRecord?.permissions ?? []).map(
        (p) => p.key,
      );

      // Add user to request object
      req.user = {
        id: user.id,
        email: user.email,
        role: user.role, // @deprecated legacy flat role string, kept for backward compatibility
        roleId: user.role_id,
        roleName: user.roleRecord?.name,
        permissions: new Set(permissionKeys),
        mis_user_id: user.mis_user_id,
        tid: gate.tenant.tid,
        termId: decoded.termId, // Attach termId from token to req.user
        academicYearId: decoded.academicYearId,
        sid: sid ?? undefined,
      };

      // Access control v2: under ACCESS_V2_MODE=enforce the MIS snapshot's
      // capabilities replace the local role's (no-op in off/shadow).
      await applyEnforcedPermissions(req);

      // "Can view" off on the student's report card closes their marks too.
      if (await guardMarks(req, res)) return;

      next();
    } catch (error: any) {
      console.error("Authentication error:", error?.message ?? error);
      return res
        .status(500)
        .json({ success: false, message: "Server error during authentication" });
    }
    });
  } catch (error) {
    console.error("Authentication error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Server error during authentication" });
  }
};

/**
 * @deprecated Grant access to specific roles by string comparison. Superseded
 * by `authorizePermission`, which checks the resolved permission set instead
 * of a flat role string, allowing custom roles to be created without code
 * changes. Retained only until every route/controller call site has been
 * migrated and verified.
 */
export const authorize = (...roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `User role ${req.user.role} is not authorized to access this route`,
      });
    }
    next();
  };
};

// Grant access if the user holds ANY of the given permissions (OR semantics),
// matching the OR-style usage the deprecated `authorize(...roles)` had.
export const authorizePermission = (...required: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const granted: Set<string> = req.user?.permissions ?? new Set();
    const has = required.some((perm) => granted.has(perm));
    shadowCompareGuard(req, required, "any", has);
    if (!has) {
      if ((req as any).accessUnavailable) return denyResponse(req, res);
      return res.status(403).json({
        success: false,
        message: `Missing required permission: ${required.join(" or ")}`,
      });
    }
    next();
  };
};

// Grant access only if the user holds ALL of the given permissions (AND
// semantics) — for the rare route that genuinely needs more than one
// capability at once.
export const authorizeAllPermissions = (...required: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const granted: Set<string> = req.user?.permissions ?? new Set();
    const has = required.every((perm) => granted.has(perm));
    shadowCompareGuard(req, required, "all", has);
    if (!has) {
      if ((req as any).accessUnavailable) return denyResponse(req, res);
      return res.status(403).json({
        success: false,
        message: `Missing required permissions: ${required.join(" and ")}`,
      });
    }
    next();
  };
};

// Access control v2: a route whose capability changes under the v2 model
// (e.g. the class-teacher comment moves from REPORT_CARDS_EDIT to
// REPORT_CARDS_COMMENT). off/shadow: exactly authorizePermission(...legacy)
// (shadow also records where v2 would differ); enforce: any of `v2`.
export const authorizeCapability = (opts: { legacy: string[]; v2: string[] }) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const granted: Set<string> = req.user?.permissions ?? new Set();
    const enforce = accessMode() === "enforce";
    const required = enforce ? opts.v2 : opts.legacy;
    const has = required.some((perm) => granted.has(perm));
    if (!enforce) shadowCompareGuard(req, opts.v2, "any", has);
    if (!has) {
      if ((req as any).accessUnavailable) return denyResponse(req, res);
      return res.status(403).json({
        success: false,
        message: `Missing required permission: ${required.join(" or ")}`,
      });
    }
    next();
  };
};

// Allow access if the requesting user is acting on their own resource
// (req.params[idParam] === req.user.id), OR if they hold one of the given
// "view/manage others" permissions. This is the general "own vs anyone's X"
// pattern used across users, submissions, quiz results, report cards, and
// proctoring sessions.
export const selfOrPermission = (idParam: string, ...permsForOthers: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const targetId = String(req.params[idParam]);
    const isSelf = req.user && String(req.user.id) === targetId;
    const granted: Set<string> = req.user?.permissions ?? new Set();
    const hasOverride = permsForOthers.some((perm) => granted.has(perm));
    shadowCompareGuard(req, permsForOthers, "any", isSelf || hasOverride, { selfPasses: isSelf });
    if (!isSelf && !hasOverride) {
      if ((req as any).accessUnavailable) return denyResponse(req, res);
      return res.status(403).json({
        success: false,
        message: "Not authorized to access this resource",
      });
    }
    next();
  };
};

// Require a short-lived step-up token (X-Db-Access-Token) proving the admin
// recently re-entered their password, in addition to the normal session JWT.
// Used to gate the Database Management tool's raw-SQL/table-CRUD endpoints.
export const requireDbStepUp = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const token = req.headers["x-db-access-token"];

  if (!token || typeof token !== "string") {
    return res.status(401).json({
      success: false,
      message: "Database access token required",
    });
  }

  try {
    // Signed with a key derived from JWT_SECRET, typed, and bound to this
    // user AND this school (TM-ISO-1): a step-up from one school never opens
    // the console of another, and it is never a session.
    verifyDbStepUpToken(token, { id: Number(req.user?.id), tid: req.tenant?.tid });
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired database access token",
    });
  }
};

// Check if user is enrolled in course
export const checkEnrollment = (courseIdParam = "courseId") => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { UserCourse } = require("../models");
      const courseId = req.params[courseIdParam] || req.params.id;
      const userId = req.user.id;

      const enrollment = await UserCourse.findOne({
        where: { user_id: userId, course_id: parseInt(courseId) },
      });

      if (!enrollment) {
        return res.status(403).json({
          success: false,
          message: "Not enrolled in this course",
        });
      }

      next();
    } catch (error) {
      console.error("Enrollment check error:", error);
      return res.status(500).json({ success: false, message: "Server error" });
    }
  };
};

// Check if user is the owning instructor of the assignment being mutated (or admin).
// Courses themselves live in the external MIS (the local Course/UserCourse tables
// were dropped — see migration 20260114224114-drop-courses-and-user-courses-tables),
// so "owns the course" is determined via Assignment.created_by, the same field
// quiz.controller.ts/question.controller.ts already use for this check.
export const isCourseInstructor = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { Assignment } = require("../models");

    const assignment = await Assignment.findByPk(req.params.id);

    if (!assignment) {
      return res
        .status(404)
        .json({ success: false, message: "Assignment not found" });
    }

    if (!canManageAssignment(req.user, assignment)) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to modify this assignment",
      });
    }

    next();
  } catch (error) {
    console.error("Course instructor check error:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
