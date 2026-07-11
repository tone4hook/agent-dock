import { z } from "zod";

const runtimeSettingsObjectSchema = z.object({
  workspaceDir: z.string().trim().min(1).nullable().default(null),
  defaultShell: z.string().trim().nullable().default(null),
  claudeExecutable: z.string().trim().min(1).default("claude"),
  claudeArgs: z
    .array(z.string())
    .superRefine((args, ctx) => {
      const prohibited = new Set(["-p", "--print", "--bg", "--background"]);
      args.forEach((arg, index) => {
        if (prohibited.has(arg)) {
          ctx.addIssue({
            code: "custom",
            message: `${arg} is not allowed; AgentDock starts interactive Claude sessions only`,
            path: [index],
          });
        }
      });
    })
    .default([]),
  terminalFontSize: z.number().int().min(10).max(24).default(14),
  terminalTheme: z.enum(["system", "dark", "light"]).default("system"),
  contextArtifactsEnabled: z.boolean().default(true),
  mcpToken: z.string().trim().min(24).nullable().default(null),
});

export const runtimeSettingsSchema = z.preprocess((value) => {
  if (!value || typeof value !== "object") return value;
  const record = { ...(value as Record<string, unknown>) };
  if (typeof record.claudeExecutable !== "string" && typeof record.claudeCommand === "string") {
    const legacy = record.claudeCommand.trim().split(/\s+/).filter(Boolean);
    record.claudeExecutable = legacy.shift() || "claude";
    if (!Array.isArray(record.claudeArgs)) record.claudeArgs = legacy;
  }
  return record;
}, runtimeSettingsObjectSchema);

export const publicRuntimeSettingsSchema = runtimeSettingsObjectSchema.omit({ mcpToken: true });
export const updateRuntimeSettingsSchema = publicRuntimeSettingsSchema;

export type RuntimeSettingsRecord = z.infer<typeof runtimeSettingsSchema>;
export type RuntimeSettingsInput = z.input<typeof runtimeSettingsSchema>;
export type PublicRuntimeSettings = z.infer<typeof publicRuntimeSettingsSchema>;
export type UpdateRuntimeSettingsInput = z.infer<typeof updateRuntimeSettingsSchema>;

export function toPublicRuntimeSettings(settings: RuntimeSettingsRecord): PublicRuntimeSettings {
  return publicRuntimeSettingsSchema.parse(settings);
}

export * from "./domain.js";
