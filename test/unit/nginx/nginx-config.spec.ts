/**
 * Unit tests for nginx.conf.template
 * Validates proxy configuration, headers, timeouts, gzip, and error handling.
 *
 * Note: /api/ and /api-backup/ location blocks are now dynamically generated
 * by docker-entrypoint.sh. This test validates the static template structure
 * and the entrypoint script logic.
 *
 * Property-based tests validate correctness properties from the design doc.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, beforeAll } from "vitest";
import fc from "fast-check";

let nginxConfig: string;
let entrypointScript: string;

beforeAll(() => {
  nginxConfig = readFileSync(
    resolve(__dirname, "../../../nginx.conf.template"),
    "utf-8"
  );
  entrypointScript = readFileSync(
    resolve(__dirname, "../../../docker-entrypoint.sh"),
    "utf-8"
  );
});

/**
 * Helper: extract content of a specific location block from the config.
 */
function extractLocationBlock(config: string, path: string): string {
  const marker = `location ${path}`;
  const start = config.indexOf(marker);
  if (start === -1) return "";
  let depth = 0;
  let blockStart = -1;
  for (let i = start; i < config.length; i++) {
    if (config[i] === "{") {
      if (depth === 0) blockStart = i;
      depth++;
    } else if (config[i] === "}") {
      depth--;
      if (depth === 0) return config.slice(blockStart, i + 1);
    }
  }
  return "";
}

function renderIamAuthzProbeLocation(env: Record<string, string> = {}): string {
  const functionStart = entrypointScript.indexOf(
    "generate_iam_authz_subject_binding_probe_location() {"
  );
  const functionEnd = entrypointScript.indexOf(
    "\n}\n\n# JSON 编码函数",
    functionStart
  );
  if (functionStart === -1 || functionEnd === -1) {
    throw new Error("IAM AuthZ probe generator function not found");
  }

  const functionSource = entrypointScript.slice(functionStart, functionEnd + 2);
  return execFileSync(
    "sh",
    [
      "-c",
      `${functionSource}\ngenerate_iam_authz_subject_binding_probe_location >/dev/null\nprintf '%s' "$IAM_AUTHZ_SUBJECT_BINDING_PROBE_LOCATION"`,
    ],
    {
      encoding: "utf-8",
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        ...env,
      },
    }
  );
}

function renderPool(name: "api" | "auth" | "config", count: number): string {
  const start = entrypointScript.indexOf("generate_lb_config() {");
  const end = entrypointScript.indexOf("\n}\n", start);
  if (start < 0 || end < 0) throw new Error("Missing pool generator");
  const path = name === "api" ? "/api/" : `/api-${name}/`;
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
  };
  for (let i = 1; i <= count; i++) {
    env[`APP_TEST_${i}_URL`] = `https://backend-${i}.example.test`;
  }
  return execFileSync(
    "sh",
    [
      "-c",
      `${entrypointScript.slice(start, end + 2)}
       generate_lb_config APP_TEST ${path} ${name} yes >/dev/null
       printf '%s' "$CHAIN_RESULT"`,
    ],
    { encoding: "utf-8", env }
  );
}

// ===========================================================================
// Static template structure tests
// ===========================================================================

describe("nginx.conf.template — static proxy location blocks", () => {
  it("contains # __API_LOCATIONS__ placeholder for dynamic API config", () => {
    expect(nginxConfig).toContain("# __API_LOCATIONS__");
  });

  it("contains # __CONFIG_LOCATIONS__ placeholder for dynamic config API", () => {
    expect(nginxConfig).toContain("# __CONFIG_LOCATIONS__");
  });

  it("contains # __AUTH_LOCATIONS__ placeholder for dynamic auth API", () => {
    expect(nginxConfig).toContain("# __AUTH_LOCATIONS__");
  });

  it("does NOT contain # __DOMAIN_LOCATIONS__ because domain config is static JSON", () => {
    expect(nginxConfig).not.toContain("# __DOMAIN_LOCATIONS__");
  });

  it("does NOT contain static /api/ location (now dynamic)", () => {
    expect(nginxConfig).not.toMatch(/location\s+\/api\/\s*\{/);
  });

  it("does NOT contain static /api-auth/ location (now dynamic)", () => {
    expect(nginxConfig).not.toMatch(/location\s+\/api-auth\/\s*\{/);
  });

  it("does NOT contain static /api-backup/ location (now dynamic)", () => {
    expect(nginxConfig).not.toContain("location /api-backup/");
  });

  it("does NOT contain /api-domain/ location because domain config is static JSON", () => {
    expect(nginxConfig).not.toMatch(/location\s+\/api-domain\/\s*\{/);
  });

  it("does NOT contain static /api-domain-backup/ location (now dynamic)", () => {
    expect(nginxConfig).not.toContain("location /api-domain-backup/");
  });

  it("contains /api-doc/ location block", () => {
    expect(nginxConfig).toContain("location /api-doc/");
  });

  it("serves the built-in WebGL path and rejects the arbitrary URL proxy", () => {
    const removedProxyExact = extractLocationBlock(
      nginxConfig,
      "= /__xrugc_proxy__"
    );
    const removedProxyPrefix = extractLocationBlock(
      nginxConfig,
      "^~ /__xrugc_proxy__/"
    );

    expect(nginxConfig).toContain("location ^~ /webgl-preview/");
    expect(nginxConfig).toContain("location = /__xrugc_proxy__");
    expect(nginxConfig).toContain("location ^~ /__xrugc_proxy__/");
    expect(nginxConfig).not.toContain("APP_UNITY_PREVIEW_UPSTREAM");
    for (const removedProxy of [removedProxyExact, removedProxyPrefix]) {
      expect(removedProxy).toContain("return 404");
      expect(removedProxy).not.toContain("proxy_pass");
    }
  });

  it("serves runtime env without immutable caching", () => {
    const block = extractLocationBlock(nginxConfig, "= /__env.js");

    expect(block).toContain("no-store, no-cache");
    expect(block).toContain("must-revalidate");
    expect(block).toContain("try_files $uri =404");
    expect(block).not.toContain("public, immutable");
  });

  it("keeps the actual SPA fallback fresh on repeated plugin visits", () => {
    // An exact location takes precedence over the general HTML rule.
    const block = extractLocationBlock(nginxConfig, "= /index.html");
    expect(block).toContain("internal;");
    expect(block).toContain(
      'add_header Cache-Control "no-cache, no-store, must-revalidate" always'
    );
  });

  it.each(["/app-release.json", "/config/plugins.json"])(
    "serves %s fresh and never falls through to the SPA",
    (path) => {
      const block = extractLocationBlock(nginxConfig, "= " + path);
      expect(block).toContain(
        'add_header Cache-Control "no-cache, no-store, must-revalidate" always'
      );
      expect(block).toContain("try_files $uri =404");
      expect(block).not.toContain("immutable");
    }
  );

  it("serves white-label domain JSON without caching", () => {
    const block = extractLocationBlock(nginxConfig, "^~ /config/domains/");

    expect(block).toContain("default_type application/json");
    expect(block).toContain(
      'add_header Cache-Control "no-cache, no-store, must-revalidate" always'
    );
    expect(block).toContain('add_header Pragma "no-cache" always');
    expect(block).toContain('add_header Expires "0" always');
    expect(block).toContain("try_files $uri =404");
    expect(block).not.toContain("public, immutable");
  });

  it("serves stable host-aware white-label paths from the generated domain map", () => {
    const block = extractLocationBlock(nginxConfig, "~ ^/white-label/?$");

    expect(nginxConfig).toContain(
      "include /usr/share/nginx/html/config/domains/white-label-nginx-map.conf;"
    );
    expect(block).toContain("default_type application/json");
    expect(block).toContain("$white_label_config_uri");
    expect(block).toContain("/config/domains/default.json");
    expect(block).toContain(
      'add_header Cache-Control "no-cache, no-store, must-revalidate" always'
    );
    expect(block).toContain(
      'add_header Access-Control-Allow-Origin "*" always'
    );
    expect(block).toContain(
      'add_header X-Content-Type-Options "nosniff" always'
    );
    expect(block).not.toContain("proxy_pass");
  });

  it("serves immutable Unity assets with precise MIME and real missing-file errors", () => {
    const block = extractLocationBlock(nginxConfig, "^~ /webgl-preview/");
    expect(block).not.toContain("proxy_pass");
    expect(block).toContain("try_files $uri =404");
    expect(block).toContain("default_type application/wasm");
    expect(block).toContain("default_type application/javascript");
    expect(block).toContain("default_type application/octet-stream");
    expect(block).toContain("add_header Content-Encoding gzip");
    expect(block).toContain("max-age=31536000, immutable");
    expect(block).toContain("connect-src 'self'");
    expect(nginxConfig).not.toContain("error_page 404 /index.html");
    const active = extractLocationBlock(
      nginxConfig,
      "= /webgl-preview/active.json"
    );
    expect(active).toContain('Cache-Control "no-store"');
  });

  it("proxy_pass uses ${APP_DOC_API_URL} variable", () => {
    expect(nginxConfig).toContain("${APP_DOC_API_URL}");
  });

  it("does NOT contain ${APP_DOMAIN_INFO_API_URL} (now dynamic)", () => {
    expect(nginxConfig).not.toContain("${APP_DOMAIN_INFO_API_URL}");
  });

  it("does NOT contain ${APP_BACKUP_DOMAIN_INFO_API_URL} (now dynamic)", () => {
    expect(nginxConfig).not.toContain("${APP_BACKUP_DOMAIN_INFO_API_URL}");
  });
});

describe("nginx.conf.template — standard headers (static locations)", () => {
  it("sets X-Real-IP header", () => {
    expect(nginxConfig).toContain("proxy_set_header X-Real-IP");
  });

  it("sets X-Forwarded-For header", () => {
    expect(nginxConfig).toContain("proxy_set_header X-Forwarded-For");
  });

  it("sets X-Forwarded-Proto header", () => {
    expect(nginxConfig).toContain("proxy_set_header X-Forwarded-Proto");
  });

  it("sets Host header to $proxy_host in static proxy locations", () => {
    const block = extractLocationBlock(nginxConfig, "/api-doc/");
    expect(block).toContain("proxy_set_header Host $proxy_host");
  });
});

describe("nginx.conf.template — HTTPS upstream (SNI)", () => {
  it("enables proxy_ssl_server_name for SNI support", () => {
    expect(nginxConfig).toContain("proxy_ssl_server_name on");
  });

  const sniLocations = ["/api-doc/"] as const;

  sniLocations.forEach((loc) => {
    it(`${loc} location has proxy_ssl_server_name`, () => {
      const block = extractLocationBlock(nginxConfig, loc);
      expect(block).toContain("proxy_ssl_server_name on");
    });
  });
});

describe("nginx.conf.template — timeout configuration (static locations)", () => {
  it("proxy_connect_timeout is 60s", () => {
    expect(nginxConfig).toContain("proxy_connect_timeout 60s");
  });

  it("proxy_read_timeout is 120s", () => {
    expect(nginxConfig).toContain("proxy_read_timeout 120s");
  });

  it("proxy_send_timeout is 120s", () => {
    expect(nginxConfig).toContain("proxy_send_timeout 120s");
  });
});

describe("nginx.conf.template — gzip preserved", () => {
  it("gzip is enabled", () => {
    expect(nginxConfig).toContain("gzip on");
  });

  it("gzip_types is configured", () => {
    expect(nginxConfig).toContain("gzip_types");
  });
});

describe("nginx.conf.template — try_files fallback preserved", () => {
  it("falls back to the SPA without probing colliding asset directories", () => {
    expect(nginxConfig).toContain("try_files $uri /index.html");
    expect(nginxConfig).not.toContain("try_files $uri $uri/ /index.html");
  });
});

describe("nginx.conf.template — custom JSON error responses", () => {
  it("has 502 custom JSON error", () => {
    expect(nginxConfig).toContain("error_page 502");
    expect(nginxConfig).toContain('"status": 502');
  });

  it("has 503 custom JSON error", () => {
    expect(nginxConfig).toContain("error_page 503");
    expect(nginxConfig).toContain('"status": 503');
  });

  it("has 504 custom JSON error", () => {
    expect(nginxConfig).toContain("error_page 504");
    expect(nginxConfig).toContain('"status": 504');
  });
});

// ===========================================================================
// docker-entrypoint.sh tests
// ===========================================================================

describe("docker-entrypoint.sh — entrypoint script structure", () => {
  it("reads APP_API_N_URL numbered environment variables", () => {
    expect(entrypointScript).toContain("APP_API");
  });

  it("reads APP_CONFIG_N_URL numbered environment variables", () => {
    expect(entrypointScript).toContain("APP_CONFIG");
  });

  it("reads APP_AUTH_N_URL numbered environment variables", () => {
    expect(entrypointScript).toContain("APP_AUTH");
  });

  it("does NOT read APP_DOMAIN_N_URL numbered environment variables", () => {
    expect(entrypointScript).not.toContain("APP_DOMAIN");
  });

  it("uses generate_lb_config function for reusable load balancing generation", () => {
    expect(entrypointScript).toContain("generate_lb_config");
  });

  it("generates /api/ failover chain", () => {
    expect(entrypointScript).toContain('"/api/"');
  });

  it("pins the Develop subject-binding probe to the reviewed xrteeth primary", () => {
    const probe = renderIamAuthzProbeLocation({
      APP_IAM_AUTHZ_SUBJECT_BINDING_PROBE_ENABLED: "true",
      APP_API_1_URL: "https://api.d.xrteeth.com",
    });

    expect(entrypointScript).toContain(
      "generate_iam_authz_subject_binding_probe_location"
    );
    expect(entrypointScript).toContain(
      'API_LOCATIONS="${IAM_AUTHZ_SUBJECT_BINDING_PROBE_LOCATION}${CHAIN_RESULT}"'
    );
    expect(entrypointScript).toContain(
      "${APP_IAM_AUTHZ_SUBJECT_BINDING_PROBE_ENABLED:-false}"
    );
    expect(entrypointScript).toContain(
      'APP_IAM_AUTHZ_SUBJECT_BINDING_PROBE_ENABLED:-false}" != "true"'
    );
    expect(entrypointScript).toContain(
      'normalized_probe_url" != "https://api.d.xrteeth.com"'
    );
    expect(entrypointScript).toContain('probe_host" != "api.d.xrteeth.com"');
    expect(probe).toContain('if ($host != "d.dev.xrugc.com")');
    expect(probe).toContain('if ($request_method != "GET")');
    expect(probe).toContain(
      'if ($request_uri != "/api/iam-authz-subject-binding-probe?iamAuthzProbe=wp3-subject-binding-v1")'
    );
    expect(probe).toContain(
      "/v1/organization/list?iamAuthzProbe=wp3-subject-binding-v1"
    );
    expect(probe).toContain("proxy_pass $iam_authz_probe_backend");
    expect(probe).toContain("proxy_ssl_name api.d.xrteeth.com");
    expect(probe).toContain("proxy_set_header Host api.d.xrteeth.com");
    expect(probe).toContain(
      "proxy_set_header Authorization $http_authorization"
    );
  });

  it("keeps the subject-binding probe outside API load balancing and failover", () => {
    const probe = renderIamAuthzProbeLocation({
      APP_IAM_AUTHZ_SUBJECT_BINDING_PROBE_ENABLED: "true",
      APP_API_1_URL: "https://api.d.xrteeth.com",
    });

    expect(probe).not.toContain("split_clients");
    expect(probe).not.toContain("api_backend_url");
    expect(probe).not.toContain("api_fb_url");
    expect(probe).not.toContain("error_page");
    expect(probe).not.toContain("rewrite");
    expect(probe).toContain("proxy_cache off");
    expect(probe).toContain("proxy_next_upstream off");
    expect(probe).toContain("proxy_intercept_errors off");
  });

  it("prevents a proxy replay of identity writes after a gateway error", () => {
    expect(nginxConfig).toContain(
      'map "$request_method:$uri" $allow_identity_failover'
    );
    expect(nginxConfig).toContain("(POST|PUT|PATCH|DELETE):/api(-auth)?/v1/");
    expect(entrypointScript).toMatch(
      /proxy_next_upstream off;\s+proxy_intercept_errors on;\s+if \(\\\$allow_identity_failover\) \{\s+error_page/
    );
  });

  it("only retries a missing backend health route for a GET with a second node", () => {
    const selector = nginxConfig.match(
      /map "\$request_method:\$uri" \$backend_health_get\s*\{([^}]+)\}/
    );
    expect(selector?.[1].replace(/\s+/g, " ").trim()).toBe(
      "default 0; ~^GET:/api(-auth)?/health$ 1;"
    );
    for (const name of ["api", "auth"] as const) {
      const path = name === "api" ? "/api/" : "/api-auth/";
      const dual = renderPool(name, 2);
      const primary = extractLocationBlock(dual, path);
      expect(primary).toContain("if ($backend_health_get)");
      expect(primary).toContain(
        `error_page 404 502 503 504 = @${name}_failover;`
      );
      expect(dual.match(/error_page 404/g)).toHaveLength(1);
      expect(extractLocationBlock(dual, `@${name}_failover`)).not.toContain(
        "error_page"
      );
      expect(renderPool(name, 1)).not.toContain("error_page 404");
    }
    expect(renderPool("config", 2)).not.toContain("error_page 404");
  });

  it("generates /api-auth/ failover chain", () => {
    expect(entrypointScript).toContain('"/api-auth/"');
  });

  it("keeps /api/ and /api-auth/ prefixes non-overlapping", () => {
    expect(entrypointScript).toContain(
      'generate_lb_config "APP_API" "/api/" "api" "yes"'
    );
    expect(entrypointScript).toContain(
      'generate_lb_config "APP_AUTH" "/api-auth/" "auth" "yes"'
    );
    expect(entrypointScript).not.toContain(
      'generate_lb_config "APP_API" "/api" "api" "yes"'
    );
  });

  it("normalizes proxy prefixes with relative redirects", () => {
    expect(entrypointScript).toContain(
      "EXACT_LOC_PATH=$(printf '%s' \"$LOC_PATH\" | sed 's|/*$||')"
    );
    expect(entrypointScript).toContain("location = ${EXACT_LOC_PATH}");
    expect(entrypointScript).toContain(
      "return 308 ${LOC_PATH}\\$is_args\\$args;"
    );
    expect(entrypointScript).not.toContain("return 308 http");
  });

  it("does NOT generate /api-domain/ failover chain", () => {
    expect(entrypointScript).not.toContain('"/api-domain/"');
  });

  it("generates /api-config/ failover chain", () => {
    expect(entrypointScript).toContain('"/api-config/"');
  });

  it("replaces # __API_LOCATIONS__ placeholder", () => {
    expect(entrypointScript).toContain("__API_LOCATIONS__");
  });

  it("replaces # __CONFIG_LOCATIONS__ placeholder", () => {
    expect(entrypointScript).toContain("__CONFIG_LOCATIONS__");
  });

  it("replaces # __AUTH_LOCATIONS__ placeholder", () => {
    expect(entrypointScript).toContain("__AUTH_LOCATIONS__");
  });

  it("does NOT replace # __DOMAIN_LOCATIONS__ placeholder", () => {
    expect(entrypointScript).not.toContain("__DOMAIN_LOCATIONS__");
  });

  it("sets proxy_ssl_server_name on for HTTPS upstream", () => {
    expect(entrypointScript).toContain("proxy_ssl_server_name on");
  });

  it("sets correct Host header per backend", () => {
    expect(entrypointScript).toContain("proxy_set_header Host ${host}");
  });

  it("preserves the original request host for upstream auth context", () => {
    expect(entrypointScript).toContain(
      "proxy_set_header X-Forwarded-Host \\$host"
    );
    expect(entrypointScript).toContain(
      "proxy_set_header X-Original-Host \\$host"
    );
  });

  it("includes GEEK custom headers in generated locations", () => {
    expect(entrypointScript).toContain("X-GEEK-Proxy");
    expect(entrypointScript).toContain("X-GEEK-Real-IP");
    expect(entrypointScript).toContain("X-GEEK-Source");
  });

  it("includes WebSocket support headers", () => {
    expect(entrypointScript).toContain("Upgrade");
    expect(entrypointScript).toContain("Connection");
  });

  it("uses error_page for failover chaining", () => {
    expect(entrypointScript).toContain(
      'FAILOVER_STATUS_CODES="${5:-502 503 504}"'
    );
    expect(entrypointScript).toContain(
      "error_page ${FAILOVER_STATUS_CODES} = @${PREFIX_NAME}_failover;"
    );
  });

  it("retries api-config on 401 to tolerate stale auth backends", () => {
    expect(entrypointScript).toContain(
      'generate_lb_config "APP_CONFIG" "/api-config/" "config" "yes" "401 502 503 504"'
    );
  });

  it("cache-busts __env.js in index.html at container startup", () => {
    expect(entrypointScript).toContain("ENV_JS_VERSION=$(date +%s)");
    expect(entrypointScript).toContain("/__env.js?v=${ENV_JS_VERSION}");
  });

  it("injects auth runtime env into __env.js", () => {
    expect(entrypointScript).toContain("AUTH_PROVIDER_JSON=");
    expect(entrypointScript).toContain("VITE_AUTH_PROVIDER_JSON=");
    expect(entrypointScript).toContain("VITE_APP_AUTH_API_JSON=");
    expect(entrypointScript).toContain("VITE_APP_WECHAT_AUTH_API_JSON=");
    expect(entrypointScript).toContain("IDENTITY_OIDC_BRIDGE_ENABLED_JSON=");
    expect(entrypointScript).toContain("IDENTITY_OIDC_CLIENT_ID_JSON=");
    expect(entrypointScript).toContain("IDENTITY_OIDC_REDIRECT_URI_JSON=");
    expect(entrypointScript).toContain("IDENTITY_OIDC_SCOPE_JSON=");
    expect(entrypointScript).toContain("AUTH_PROVIDER: ${AUTH_PROVIDER_JSON}");
    expect(entrypointScript).toContain(
      "VITE_AUTH_PROVIDER: ${VITE_AUTH_PROVIDER_JSON}"
    );
    expect(entrypointScript).toContain(
      "VITE_APP_AUTH_API: ${VITE_APP_AUTH_API_JSON}"
    );
    expect(entrypointScript).toContain(
      "VITE_APP_WECHAT_AUTH_API: ${VITE_APP_WECHAT_AUTH_API_JSON}"
    );
    expect(entrypointScript).toContain(
      "IDENTITY_OIDC_BRIDGE_ENABLED: ${IDENTITY_OIDC_BRIDGE_ENABLED_JSON}"
    );
    expect(entrypointScript).toContain(
      "IDENTITY_OIDC_CLIENT_ID: ${IDENTITY_OIDC_CLIENT_ID_JSON}"
    );
    expect(entrypointScript).toContain(
      "IDENTITY_OIDC_REDIRECT_URI: ${IDENTITY_OIDC_REDIRECT_URI_JSON}"
    );
    expect(entrypointScript).toContain(
      "IDENTITY_OIDC_SCOPE: ${IDENTITY_OIDC_SCOPE_JSON}"
    );
  });

  it("uses proxy_connect_timeout 5s for fast failover", () => {
    expect(entrypointScript).toContain("proxy_connect_timeout 5s");
  });

  it("uses rewrite to strip prefix in backup locations", () => {
    expect(entrypointScript).toContain("rewrite ^${LOC_PATH}");
  });

  it("replaces # __API_LOCATIONS__ placeholder", () => {
    expect(entrypointScript).toContain("__API_LOCATIONS__");
  });

  it("ends with exec nginx", () => {
    expect(entrypointScript).toContain("exec nginx -g");
  });
});

describe("docker-entrypoint.sh — deterministic IAM AuthZ probe generation", () => {
  it("is default-off even when APP_API_1 points at Develop xrteeth", () => {
    const generated = renderIamAuthzProbeLocation({
      APP_API_1_URL: "https://api.d.xrteeth.com",
    });

    expect(generated).toContain(
      "location = /api/iam-authz-subject-binding-probe"
    );
    expect(generated).toContain("return 404");
    expect(generated).not.toContain("proxy_pass");
  });

  it("stays disabled for a non-reviewed upstream or Host override", () => {
    for (const env of [
      {
        APP_IAM_AUTHZ_SUBJECT_BINDING_PROBE_ENABLED: "true",
        APP_API_1_URL: "https://api.d.tmrpp.com",
      },
      {
        APP_IAM_AUTHZ_SUBJECT_BINDING_PROBE_ENABLED: "true",
        APP_API_1_URL: "https://api.d.xrteeth.com",
        APP_API_1_HOST: "api.d.tmrpp.com",
      },
    ]) {
      const generated = renderIamAuthzProbeLocation(env);
      expect(generated).toContain(
        "location = /api/iam-authz-subject-binding-probe"
      );
      expect(generated).toContain("return 404");
      expect(generated).not.toContain("proxy_pass");
    }
  });

  it("generates one canonical xrteeth-only location without secondary routing", () => {
    const generated = renderIamAuthzProbeLocation({
      APP_IAM_AUTHZ_SUBJECT_BINDING_PROBE_ENABLED: "true",
      APP_API_1_URL: "https://api.d.xrteeth.com/",
      APP_API_2_URL: "https://api.d.tmrpp.com",
    });

    expect(generated).toContain(
      "location = /api/iam-authz-subject-binding-probe"
    );
    expect(generated).toContain(
      'if ($request_uri != "/api/iam-authz-subject-binding-probe?iamAuthzProbe=wp3-subject-binding-v1")'
    );
    expect(generated).toContain(
      'set $iam_authz_probe_backend "https://api.d.xrteeth.com/v1/organization/list?iamAuthzProbe=wp3-subject-binding-v1"'
    );
    expect(generated).toContain("proxy_ssl_name api.d.xrteeth.com");
    expect(generated).toContain("proxy_set_header Host api.d.xrteeth.com");
    expect(generated).toContain(
      "location ^~ /api/iam-authz-subject-binding-probe"
    );
    expect(generated).not.toContain("tmrpp");
    expect(generated).not.toContain("split_clients");
    expect(generated).not.toContain("error_page");
  });
});

// ===========================================================================
// Property-Based Tests (fast-check)
// ===========================================================================

/**
 * Feature: nginx-api-proxy, Property 1: 代理路由正确性 (static locations)
 * **Validates: Requirements 1.1, 1.2 (for domain/doc proxies)**
 */
describe("Property 1: Proxy route correctness (static locations)", () => {
  const staticRoutes = [
    { prefix: "/api-doc/", envVar: "APP_DOC_API_URL" },
  ] as const;

  it("for any static proxy prefix, the config contains the location and correct envsubst variable", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...staticRoutes),
        fc.webUrl(),
        (route, _upstreamUrl) => {
          const block = extractLocationBlock(nginxConfig, route.prefix);
          expect(block.length).toBeGreaterThan(0);
          expect(block).toContain(`\${${route.envVar}}`);
          expect(block).toContain("proxy_pass");
        }
      ),
      { numRuns: 100 }
    );
  });
});

/**
 * Feature: nginx-api-proxy, Property 2: 路径前缀剥离 (static locations)
 * **Validates: Requirements 1.3**
 */
describe("Property 2: Path prefix stripping (static locations)", () => {
  const staticPrefixes = ["/api-doc/"] as const;

  it("proxy_pass ends with trailing slash to strip prefix", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...staticPrefixes),
        fc.stringMatching(/^[a-zA-Z0-9/_-]{1,50}$/),
        (prefix, _pathSegment) => {
          const block = extractLocationBlock(nginxConfig, prefix);
          const proxyPassMatch = block.match(/proxy_pass\s+(\S+);/);
          expect(proxyPassMatch).not.toBeNull();
          expect(proxyPassMatch![1]).toMatch(/\/$/);
        }
      ),
      { numRuns: 100 }
    );
  });
});

/**
 * Feature: nginx-api-proxy, Property 3: GEEK 自定义请求头完整性
 * **Validates: Requirements 1.6, 1.7, 1.8**
 *
 * Verifies the entrypoint script generates GEEK headers for dynamic locations.
 */
describe("Property 3: GEEK custom header completeness (entrypoint)", () => {
  const geekHeaders = [
    "X-GEEK-Proxy",
    "X-GEEK-Real-IP",
    "X-GEEK-Source",
  ] as const;

  it("for any GEEK header, the entrypoint script includes it in generated locations", () => {
    fc.assert(
      fc.property(fc.constantFrom(...geekHeaders), (header) => {
        expect(entrypointScript).toContain(header);
      }),
      { numRuns: 100 }
    );
  });
});

/**
 * Feature: nginx-api-proxy, Property 4: 模板替换往返一致性 (static locations)
 * **Validates: Requirements 2.1, 2.2, 2.3**
 */
describe("Property 4: Template substitution round-trip consistency", () => {
  it("all static envsubst variables appear in their respective proxy_pass directives", () => {
    const envVarRoutes = [
      { prefix: "/api-doc/", envVar: "APP_DOC_API_URL" },
    ] as const;

    fc.assert(
      fc.property(fc.constantFrom(...envVarRoutes), (route) => {
        expect(nginxConfig).toContain(`\${${route.envVar}}`);
        const block = extractLocationBlock(nginxConfig, route.prefix);
        expect(block).toContain(`proxy_pass \${${route.envVar}}/`);
      }),
      { numRuns: 100 }
    );
  });
});

/**
 * Feature: nginx-api-proxy, Property 5: 环境感知 URL 选择
 * **Validates: Requirements 3.1, 3.2, 3.3, 3.5**
 */
describe("Property 5: Environment-aware URL selection", () => {
  it("production environment returns relative paths for proxy endpoints", () => {
    fc.assert(
      fc.property(fc.webUrl(), (_apiUrl) => {
        const envSource = readFileSync(
          resolve(__dirname, "../../../src/environment.ts"),
          "utf-8"
        );
        expect(envSource).toMatch(/:\s*["']\/api["']/);
        expect(envSource).toContain("/api-auth");
        expect(envSource).toContain("https://auth.bujiaban.com");
        expect(envSource).toMatch(/:\s*["']\/api-config\/api["']/);
        expect(envSource).toMatch(/:\s*["']\/api-doc["']/);
      }),
      { numRuns: 100 }
    );
  });

  it("development environment uses VITE env variables", () => {
    fc.assert(
      fc.property(fc.webUrl(), (_url) => {
        const envSource = readFileSync(
          resolve(__dirname, "../../../src/environment.ts"),
          "utf-8"
        );
        expect(envSource).toContain("VITE_APP_API_URL");
        expect(envSource).toContain("VITE_APP_AUTH_API");
        expect(envSource).toContain("VITE_APP_WECHAT_AUTH_API");
        expect(envSource).toContain("import.meta.env.DEV");
      }),
      { numRuns: 100 }
    );
  });

  it("uses the same-origin WebGL preview path by default", () => {
    const envSource = readFileSync(
      resolve(__dirname, "../../../src/environment.ts"),
      "utf-8"
    );

    expect(envSource).toContain("/webgl-preview/active.json");
    expect(envSource).not.toContain("VITE_APP_UNITY_PREVIEW_URL");
    expect(envSource).not.toContain("runtimeEnv.UNITY_PREVIEW_URL");
  });

  it("environment.ts does not import ReplaceURL, ReplaceIP, or GetIP", () => {
    fc.assert(
      fc.property(fc.constant(null), () => {
        const envSource = readFileSync(
          resolve(__dirname, "../../../src/environment.ts"),
          "utf-8"
        );
        expect(envSource).not.toContain("ReplaceURL");
        expect(envSource).not.toContain("ReplaceIP");
        expect(envSource).not.toContain("GetIP");
      }),
      { numRuns: 100 }
    );
  });
});

/**
 * Feature: nginx-api-proxy, Property 6: 静态文件回退
 * **Validates: Requirements 7.4**
 */
describe("Property 6: Static file fallback", () => {
  it("for any non-proxy path, the config has try_files fallback to index.html", () => {
    fc.assert(
      fc.property(
        fc
          .stringMatching(/^\/[a-z]{1,20}$/)
          .filter((p) => !p.startsWith("/api") && !p.startsWith("/api-doc")),
        (_path) => {
          expect(nginxConfig).toContain("try_files $uri /index.html");
          expect(nginxConfig).not.toContain("try_files $uri $uri/ /index.html");
          expect(nginxConfig).toMatch(/location\s+\/\s*\{/);
        }
      ),
      { numRuns: 100 }
    );
  });
});
