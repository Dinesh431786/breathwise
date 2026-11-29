import type { RequestHandler } from "express";
import {
  contentSecurityPolicy,
  crossOriginOpenerPolicy,
  crossOriginResourcePolicy,
  originAgentCluster,
  referrerPolicy,
  strictTransportSecurity,
  xContentTypeOptions,
  xDnsPrefetchControl,
  xDownloadOptions,
  xFrameOptions,
  xPermittedCrossDomainPolicies,
  xXssProtection,
} from "helmet";

/** Browser features the app never uses. */
const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=()";

/**
 * Security headers: Helmet's default protections, listed one per header so each is explicit and reviewable.
 * Values match vercel.json (used for CDN-served assets), so responses never carry conflicting headers.
 */
export function securityHeaders(): RequestHandler[] {
  const permissionsPolicy: RequestHandler = (_req, res, next) => {
    res.setHeader("Permissions-Policy", PERMISSIONS_POLICY);
    next();
  };
  return [
    contentSecurityPolicy({
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    }),
    crossOriginOpenerPolicy(),
    crossOriginResourcePolicy(),
    originAgentCluster(),
    referrerPolicy({ policy: "strict-origin-when-cross-origin" }),
    strictTransportSecurity(),
    xContentTypeOptions(),
    xDnsPrefetchControl(),
    xDownloadOptions(),
    xFrameOptions({ action: "deny" }),
    xPermittedCrossDomainPolicies(),
    xXssProtection(),
    permissionsPolicy,
  ];
}
