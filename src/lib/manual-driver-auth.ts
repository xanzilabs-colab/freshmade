import { z } from "zod";

const DRIVER_AUTH_EMAIL_DOMAIN = "drivers.freshamade.co.za";
const DRIVER_AUTH_EMAIL_PATTERN = /^d27[1-9]\d{8}@drivers\.freshamade\.co\.za$/i;

export const manualDriverInputSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  address: z.string().trim().min(5).max(300),
  phone: z.string().min(5).max(30),
  email: z.string().trim().max(254).default(""),
  password: z.string().max(128).default(""),
  vehicleType: z.enum(["car", "motorcycle", "bike"]),
}).superRefine((input, context) => {
  if (Boolean(input.email) !== Boolean(input.password)) {
    context.addIssue({ code: "custom", path: ["email"], message: "Enter both email and password, or leave both blank." });
  }
  if (input.email && !z.string().email().safeParse(input.email).success) {
    context.addIssue({ code: "custom", path: ["email"], message: "Enter a valid email address." });
  }
  if (input.password && input.password.length < 10) {
    context.addIssue({ code: "custom", path: ["password"], message: "Use a password with at least 10 characters." });
  }
});

export function manualDriverAuthEmail(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (!/^27[1-9]\d{8}$/.test(digits)) throw new Error("A normalized South African phone number is required.");
  return `d${digits}@${DRIVER_AUTH_EMAIL_DOMAIN}`;
}

export function isManualDriverAuthEmail(email: string | null | undefined): email is string {
  return typeof email === "string" && DRIVER_AUTH_EMAIL_PATTERN.test(email);
}

export function manualDriverWelcomeMessage(fullName: string, loginUrl: string) {
  return `Hello ${fullName}, welcome to Fetcha!\n\nComplete your driver setup and sign in here: ${loginUrl}\n\nUse the WhatsApp code sent to you, or your email and password if those were set up. Never share your sign-in code.`;
}
