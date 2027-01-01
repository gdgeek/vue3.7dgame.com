import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (name: string) =>
  readFileSync(resolve(__dirname, "../../..", name), "utf8");
const template = read("nginx.conf.template");
const script = read("docker-entrypoint.sh");
const dev = {
  APP_API_1_URL: "https://api.d.b0.01xr.com",
  APP_API_2_URL: "https://api.d.b1.01xr.com",
};

function render(env: Record<string, string>) {
  const end = script.indexOf("# --- 4. 生成 resolver");
  if (end < 0) throw Error("Missing configuration generator");
  return execFileSync(
    "sh",
    [
      "-c",
      script.slice(0, end) +
        '\nprintf "%s\\n" "$LB_HTTP_BLOCK" "$AIUI_LOCATIONS"',
    ],
    {
      env: { PATH: process.env.PATH, ...env },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
}

describe("AIUI development proxy", () => {
  it("keeps internal sessions and disabled AIUI paths out of the public UI", () => {
    expect(template).toContain(
      "location ~* ^/api-auth/internal/session(/|$) { return 404; }"
    );
    expect(template).toContain("location ^~ /api-aiui/ { return 404; }");
    expect(template).toContain("# __AIUI_LOCATIONS__");
    expect(script).toContain(
      'inject_locations "# __AIUI_LOCATIONS__" "$AIUI_LOCATIONS"'
    );
  });

  it("auto-enables only the ordered development pair with neither override set", () => {
    const disabled: Record<string, string>[] = [
      {},
      { APP_API_1_URL: dev.APP_API_1_URL },
      { ...dev, APP_API_1_URL: "https://api.b0.01xr.com" },
      { ...dev, APP_API_2_URL: "https://api.b1.01xr.com" },
      { APP_API_1_URL: dev.APP_API_2_URL, APP_API_2_URL: dev.APP_API_1_URL },
      { ...dev, APP_AIUI_1_URL: "", APP_AIUI_2_URL: "" },
      { ...dev, APP_AIUI_1_URL: "https://a.example.test" },
    ];
    for (const env of disabled) {
      expect(render(env)).not.toMatch(/\$aiui_(pool|upgrade|connection)/);
    }
    const active = render(dev);
    expect(active).toContain('split_clients "$request_id" $aiui_pool');
    expect(active).toContain(
      "if ($host !~ ^(d[.])?dev[.]xrugc[.]com$) { return 404; }"
    );
    expect(active).toContain(
      'map $aiui_pool $aiui_backend_url {\n    1 "https://aiui.d.b0.01xr.com";\n    2 "https://aiui.d.b1.01xr.com";'
    );
    expect(active).toContain(
      'map $aiui_pool $aiui_fb_host {\n    1 "aiui.d.b1.01xr.com";\n    2 "aiui.d.b0.01xr.com";'
    );
  });

  it("permits explicit HTTPS pairs with derived Host and SNI only", () => {
    const active = render({
      APP_AIUI_1_URL: "https://a.example.test",
      APP_AIUI_2_URL: "https://b.example.test",
      APP_AIUI_1_HOST: "other.example.test",
      APP_AIUI_3_URL: "https://third.example.test",
    });
    expect(active).toContain('1 "a.example.test";');
    expect(active).toContain('2 "b.example.test";');
    expect(active).not.toMatch(/other\.example|third\.example/);
    for (const bad of [
      "https://b.example.test",
      "https://a.example.test/path",
      "https://a.example.test\ninvalid",
      "http://a.example.test",
      "https://user@a.example.test",
      "https://a.example.test?param",
    ]) {
      expect(
        render({
          ...dev,
          APP_AIUI_1_URL: bad,
          APP_AIUI_2_URL: "https://b.example.test",
        })
      ).not.toContain("$aiui_pool");
    }
  });

  it("allows the complete AIX envelope and upgrades only classroom reads", () => {
    const active = render(dev);
    expect(active).toContain(
      `client_max_body_size ${4 + 400000 + 2 * 1024 * 1024};`
    );
    expect(active).toContain(
      'map "$request_method:$request_uri:$http_upgrade" $aiui_upgrade {\n    default "";'
    );
    const pattern = active.match(/"~([^"]+)" websocket;/)?.[1];
    expect(pattern).toBe(
      "^GET:/api-aiui/v1/classroom/[0-9a-f]{32}:(?i:websocket)$"
    );
    expect(active).toContain(
      "map $aiui_upgrade $aiui_connection {\n    default close;\n    websocket upgrade;"
    );
  });

  it("forwards full paths, strips service credentials, fails over only on GET", () => {
    const active = render(dev);
    expect(active).toContain("location ^~ /api-aiui/v1/");
    expect(active).not.toContain("rewrite ");
    expect(active).toMatch(
      /if \(\$request_method = GET\) \{\s+error_page 502 503 504 = @aiui_failover;\s+\}/
    );
    expect(active.match(/error_page/g)).toHaveLength(1);
    for (const upstream of ["backend", "fb"]) {
      expect(active).toContain(
        "proxy_pass $aiui_" + upstream + "_url$request_uri;"
      );
      expect(active).toContain(
        "proxy_set_header Host $aiui_" + upstream + "_host;"
      );
      expect(active).toContain("proxy_ssl_name $aiui_" + upstream + "_host;");
    }
    for (const directive of [
      "proxy_http_version 1.1;",
      "proxy_set_header Upgrade $aiui_upgrade;",
      "proxy_set_header Connection $aiui_connection;",
      "proxy_next_upstream off;",
      'proxy_set_header X-AIUI-Service-Key "";',
      'proxy_set_header Cookie "";',
      "proxy_cache off;",
      "proxy_ssl_server_name on;",
      "proxy_ssl_verify on;",
      "proxy_set_header Authorization $http_authorization;",
    ]) {
      expect(active.split(directive)).toHaveLength(3);
    }
  });
});
