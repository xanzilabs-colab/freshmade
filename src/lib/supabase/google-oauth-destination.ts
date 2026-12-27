export type GoogleOAuthApp = "customer" | "vendor" | "driver";

export type GoogleOAuthDestination =
  | { kind: "disabled" }
  | { kind: "forbidden" }
  | { kind: "success"; destination: string };

export function getGoogleOAuthDestination(
  app: GoogleOAuthApp,
  role: string,
  intent?: string | null,
): GoogleOAuthDestination {
  if (role === "admin") return { kind: "disabled" };
  if (role !== app && role !== "customer") return { kind: "forbidden" };

  const destination = role === "vendor"
    ? "/vendor"
    : role === "driver"
      ? "/driver"
      : app === "customer" && intent === "link"
        ? "/account/profile"
        : app === "vendor"
          ? "/vendor/google-signup"
          : app === "driver"
            ? "/driver/apply"
            : "/orders";
  return { kind: "success", destination };
}
