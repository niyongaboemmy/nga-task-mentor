import { z } from "zod";
import { AppSetting } from "../../models/AiSettings.model";

/**
 * The Studio welcome / tour state per person (plan 10.1). There is no user
 * preferences table, so it is an app setting `studio.onboarding.u<userId>`
 * in the tenant database. Personal UI state: not audited.
 */

export const OnboardingSchema = z
  .object({
    version: z.literal(1),
    welcomed: z.boolean(),
    tour: z
      .object({
        status: z.enum(["never", "active", "ended", "done"]),
        stop: z.number().int().min(0).max(99),
        furthest: z.number().int().min(0).max(99),
      })
      .strict(),
    updated_at: z.string().datetime({ offset: true }),
  })
  .strict();

export type OnboardingState = z.infer<typeof OnboardingSchema>;

const keyOf = (userId: number) => `studio.onboarding.u${userId}`;

export async function getOnboarding(userId: number | null): Promise<OnboardingState | null> {
  if (!userId) return null;
  const row = await AppSetting.findByPk(keyOf(userId));
  if (!row?.value) return null;
  try {
    const parsed = OnboardingSchema.safeParse(JSON.parse(row.value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function saveOnboarding(userId: number | null, state: OnboardingState): Promise<OnboardingState> {
  if (!userId) return state;
  await AppSetting.upsert({ key: keyOf(userId), value: JSON.stringify(state), updated_by: userId, updated_at: new Date() } as any);
  return state;
}
