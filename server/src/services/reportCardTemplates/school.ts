import type { Request } from "express";
import { getSchoolProfile } from "../schoolProfile";
import { getBranding } from "../tenantSettings";
import { verifyBase } from "./verification";

/**
 * The school block the Studio preview prints (client CardSchool): the MIS
 * school profile first, the tenant branding for anything MIS leaves empty.
 * Never throws: a missing profile still gives the branding name.
 */
export interface CardSchoolJson {
  name: string;
  tagline?: string;
  phone?: string;
  email?: string;
  district?: string;
  head_name?: string;
  verify_base: string;
}

export async function cardSchool(req: Request | null): Promise<CardSchoolJson> {
  const [branding, profile] = await Promise.all([
    getBranding().catch(() => null),
    getSchoolProfile(req)
      .then((r) => r.profile)
      .catch(() => null),
  ]);
  const out: CardSchoolJson = { name: profile?.name?.trim() || branding?.name || "", verify_base: verifyBase() };
  const tagline = profile?.address?.trim() || branding?.address_line;
  if (tagline) out.tagline = tagline;
  if (profile?.contact_phone) out.phone = profile.contact_phone;
  if (profile?.contact_email) out.email = profile.contact_email;
  if (profile?.district) out.district = profile.district;
  if (profile?.head_teacher_name) out.head_name = profile.head_teacher_name;
  return out;
}
