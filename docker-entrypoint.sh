#!/bin/sh
set -e

# ============================================================
# docker-entrypoint.sh
# 动态生成 Nginx 负载均衡 + failover 配置
#
# 环境变量格式：
#   APP_API_1_URL=https://api.xrteeth.com
#   APP_API_1_WEIGHT=60                        （可选，默认平均分配）
#   APP_API_2_URL=https://api.tmrpp.com
#   APP_API_2_WEIGHT=30
#   APP_API_3_URL=https://api.third.com
#   APP_API_3_WEIGHT=10
#   APP_AUTH_1_URL=https://identity.d.xrteeth.com
#   APP_AUTH_2_URL=https://identity.d.tmrpp.com
#   APP_AIUI_1_URL=https://aiui-a.example.test   （仅开发站，两个 HTTPS 源站同时设置）
#   APP_AIUI_2_URL=https://aiui-b.example.test
#   AUTH_PROVIDER=identity
#   VITE_AUTH_PROVIDER=identity
#   VITE_APP_AUTH_API=/api-auth
#   VITE_APP_WECHAT_AUTH_API=https://auth.bujiaban.com
#   APP_CONFIG_1_URL=https://system-admin.plugins.xrugc.com/backend/api
#   APP_CONFIG_2_URL=https://system-admin-backup.plugins.xrugc.com/backend/api
#   APP_DOC_API_URL=https://hololens2.cn/wp-json/wp/v2
#   APP_RESOLVER=8.8.8.8 223.5.5.5             （可选，DNS 解析服务器）
#
# 生成负载均衡 + failover：
#   split_clients 按权重分流 → map 映射后端 URL/Host
#   /api/        → 加权分流到 APP_API_N → failover 到环形下一个
#   /api-auth/   → 加权分流到 APP_AUTH_N → failover 到环形下一个
#   /api-config/ → 加权分流到 APP_CONFIG_N → failover 到环形下一个
# ============================================================

TEMPLATE="/etc/nginx/templates/default.conf.template"
OUTPUT="/etc/nginx/conf.d/default.conf"

# 全局累积变量（http 层级配置：split_clients + map）
LB_HTTP_BLOCK=""

# ============================================================
# generate_lb_config
#   通用函数：为指定前缀生成负载均衡配置
#
# 参数：
#   $1 = ENV_PREFIX   环境变量前缀（如 APP_API 或 APP_CONFIG）
#   $2 = LOC_PATH     location 路径（如 /api/ 或 /api-config/）
#   $3 = PREFIX_NAME  Nginx 变量名前缀（如 api 或 domain）
#   $4 = WITH_GEEK    是否包含 GEEK 自定义头和 WebSocket（yes/no）
#   $5 = FAILOVER_STATUS_CODES  触发 failover 的状态码（可选，默认 502 503 504）
#
# 输出（通过全局变量）：
#   LB_HTTP_BLOCK  += split_clients + map 块（http 层级）
#   CHAIN_RESULT    = location 块（server 层级）
# ============================================================
generate_lb_config() {
  ENV_PREFIX="$1"
  LOC_PATH="$2"
  PREFIX_NAME="$3"
  WITH_GEEK="$4"
  FAILOVER_STATUS_CODES="${5:-502 503 504}"
  EXACT_LOC_PATH=$(printf '%s' "$LOC_PATH" | sed 's|/*$||')

  CHAIN_RESULT=""

  # --- 1. 收集后端信息 ---
  TOTAL=0
  i=1
  while true; do
    eval "url=\$${ENV_PREFIX}_${i}_URL"
    if [ -z "$url" ]; then
      break
    fi

    eval "host=\$${ENV_PREFIX}_${i}_HOST"
    eval "weight=\$${ENV_PREFIX}_${i}_WEIGHT"

    # 自动从 URL 提取 Host
    if [ -z "$host" ]; then
      host=$(echo "$url" | sed -E 's|https?://||' | sed 's|/.*||' | sed 's|:.*||')
    fi

    TOTAL=$((TOTAL + 1))
    eval "LB_URL_${TOTAL}=\"${url}\""
    eval "LB_HOST_${TOTAL}=\"${host}\""
    eval "LB_WEIGHT_${TOTAL}=\"${weight}\""
    i=$((i + 1))
  done

  if [ "$TOTAL" -eq 0 ]; then
    echo "[entrypoint] WARNING: No ${ENV_PREFIX}_N_URL configured, skipping ${LOC_PATH}"
    return
  fi

  echo "[entrypoint] ---- ${LOC_PATH} load balancing ----"
  echo "[entrypoint] Found $TOTAL backend(s)"

  # 打印后端列表
  i=1
  while [ "$i" -le "$TOTAL" ]; do
    eval "u=\$LB_URL_${i}"
    eval "h=\$LB_HOST_${i}"
    eval "w=\$LB_WEIGHT_${i}"
    echo "[entrypoint]   Backend $i: $u (Host: $h, Weight: ${w:-auto})"
    i=$((i + 1))
  done

  # --- GEEK 头和 WebSocket 块 ---
  GEEK_BLOCK=""
  if [ "$WITH_GEEK" = "yes" ]; then
    GEEK_BLOCK="
        # GEEK 自定义请求头
        proxy_set_header X-GEEK-Proxy \"true\";
        proxy_set_header X-GEEK-Real-IP \$remote_addr;
        proxy_set_header X-GEEK-Source \"nginx\";

        # WebSocket 支持
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \"upgrade\";

        # 请求体大小
        client_max_body_size 50m;"
  fi

  # ==========================================================
  # 单后端：退化为简单反向代理 + resolver 动态解析
  # ==========================================================
  if [ "$TOTAL" -eq 1 ]; then
    eval "url=\$LB_URL_1"
    eval "host=\$LB_HOST_1"

    echo "[entrypoint] Mode: single backend (resolver-enabled)"

    CHAIN_RESULT="
    # ============ 反向代理 - ${EXACT_LOC_PATH} 规范化 ============
    location = ${EXACT_LOC_PATH} {
        return 308 ${LOC_PATH}\$is_args\$args;
    }

    # ============ 反向代理 - ${LOC_PATH} (单后端 + DNS 动态解析) ============
    location ${LOC_PATH} {
        set \$${PREFIX_NAME}_single_backend \"${url}\";
        rewrite ^${LOC_PATH}(.*)\$ /\$1 break;
        proxy_pass \$${PREFIX_NAME}_single_backend;
        proxy_next_upstream off;

        # HTTPS 上游：启用 SNI
        proxy_ssl_server_name on;
        proxy_set_header Host ${host};
        proxy_set_header X-Forwarded-Host \$host;
        proxy_set_header X-Original-Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
${GEEK_BLOCK}
        # 超时配置
        proxy_connect_timeout 5s;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }"
    return
  fi

  # ==========================================================
  # 多后端：split_clients 加权分流 + map 映射 + failover
  # ==========================================================
  echo "[entrypoint] Mode: load balancing ($TOTAL backends)"

  # --- 2. 计算权重 ---
  TOTAL_WEIGHT=0
  HAS_WEIGHT=0
  i=1
  while [ "$i" -le "$TOTAL" ]; do
    eval "w=\$LB_WEIGHT_${i}"
    if [ -n "$w" ]; then
      HAS_WEIGHT=1
      TOTAL_WEIGHT=$((TOTAL_WEIGHT + w))
    fi
    i=$((i + 1))
  done

  # 未指定权重时平均分配
  if [ "$HAS_WEIGHT" -eq 0 ]; then
    i=1
    while [ "$i" -le "$TOTAL" ]; do
      eval "LB_WEIGHT_${i}=1"
      i=$((i + 1))
    done
    TOTAL_WEIGHT=$TOTAL
  else
    # 为未指定权重的后端设置默认权重 1
    i=1
    while [ "$i" -le "$TOTAL" ]; do
      eval "w=\$LB_WEIGHT_${i}"
      if [ -z "$w" ]; then
        eval "LB_WEIGHT_${i}=1"
        TOTAL_WEIGHT=$((TOTAL_WEIGHT + 1))
      fi
      i=$((i + 1))
    done
  fi

  # --- 3. 生成 split_clients（加权分流）---
  SC="
# ---- ${LOC_PATH} 加权分流 ----
split_clients \"\$request_id\" \$${PREFIX_NAME}_pool {"
  i=1
  while [ "$i" -le "$TOTAL" ]; do
    eval "w=\$LB_WEIGHT_${i}"
    if [ "$i" -eq "$TOTAL" ]; then
      SC="${SC}
    * ${i};"
    else
      # 使用 awk 计算百分比（避免 shell 整除截断）
      pct=$(awk "BEGIN{printf \"%.1f\", ${w}/${TOTAL_WEIGHT}*100}")
      SC="${SC}
    ${pct}% ${i};"
    fi
    i=$((i + 1))
  done
  SC="${SC}
}"

  # --- 4. 生成 map（URL 和 Host 映射）---
  MAP_URL="
# ---- ${LOC_PATH} 后端 URL 映射 ----
map \$${PREFIX_NAME}_pool \$${PREFIX_NAME}_backend_url {"
  MAP_HOST="
# ---- ${LOC_PATH} 后端 Host 映射 ----
map \$${PREFIX_NAME}_pool \$${PREFIX_NAME}_backend_host {"

  i=1
  while [ "$i" -le "$TOTAL" ]; do
    eval "u=\$LB_URL_${i}"
    eval "h=\$LB_HOST_${i}"
    MAP_URL="${MAP_URL}
    ${i} \"${u}\";"
    MAP_HOST="${MAP_HOST}
    ${i} \"${h}\";"
    i=$((i + 1))
  done
  MAP_URL="${MAP_URL}
}"
  MAP_HOST="${MAP_HOST}
}"

  # --- 5. 生成 failover map（环形：N → (N%TOTAL)+1）---
  FB_MAP_URL="
# ---- ${LOC_PATH} Failover URL 映射（环形）----
map \$${PREFIX_NAME}_pool \$${PREFIX_NAME}_fb_url {"
  FB_MAP_HOST="
# ---- ${LOC_PATH} Failover Host 映射（环形）----
map \$${PREFIX_NAME}_pool \$${PREFIX_NAME}_fb_host {"

  i=1
  while [ "$i" -le "$TOTAL" ]; do
    fb_idx=$(( (i % TOTAL) + 1 ))
    eval "fu=\$LB_URL_${fb_idx}"
    eval "fh=\$LB_HOST_${fb_idx}"
    FB_MAP_URL="${FB_MAP_URL}
    ${i} \"${fu}\";"
    FB_MAP_HOST="${FB_MAP_HOST}
    ${i} \"${fh}\";"
    i=$((i + 1))
  done
  FB_MAP_URL="${FB_MAP_URL}
}"
  FB_MAP_HOST="${FB_MAP_HOST}
}"

  # 累积到 http 层级配置
  LB_HTTP_BLOCK="${LB_HTTP_BLOCK}${SC}${MAP_URL}${MAP_HOST}${FB_MAP_URL}${FB_MAP_HOST}"

  # 打印分流比例
  echo "[entrypoint] Traffic split (total weight: $TOTAL_WEIGHT):"
  i=1
  while [ "$i" -le "$TOTAL" ]; do
    eval "w=\$LB_WEIGHT_${i}"
    eval "u=\$LB_URL_${i}"
    pct=$(awk "BEGIN{printf \"%.1f\", ${w}/${TOTAL_WEIGHT}*100}")
    fb_idx=$(( (i % TOTAL) + 1 ))
    eval "fu=\$LB_URL_${fb_idx}"
    echo "[entrypoint]   Pool $i → $u (${pct}%), failover → $fu"
    i=$((i + 1))
  done

  # --- 6. 生成 location 块（server 层级）---
  # AIUI uses the same two upstream maps with a distinct full-path protocol.
  if [ "$PREFIX_NAME" = "aiui" ]; then
    return
  fi
  # 仅双节点及以上的健康检查允许在入口路由短暂缺失时切换一次。
  # 保留原有网关错误处理，业务 404 和写请求不进入这条规则。
  HEALTH_FAILOVER=""
  if [ "$PREFIX_NAME" = "api" ] || [ "$PREFIX_NAME" = "auth" ]; then
    HEALTH_FAILOVER="
        if (\$backend_health_get) {
            error_page 404 ${FAILOVER_STATUS_CODES} = @${PREFIX_NAME}_failover;
        }"
  fi
  CHAIN_RESULT="
    # ============ 反向代理 - ${EXACT_LOC_PATH} 规范化 ============
    location = ${EXACT_LOC_PATH} {
        return 308 ${LOC_PATH}\$is_args\$args;
    }

    # ============ 反向代理 - ${LOC_PATH} (负载均衡 + Failover) ============
    location ${LOC_PATH} {
        proxy_next_upstream off;
        proxy_intercept_errors on;
        if (\$allow_identity_failover) {
            error_page ${FAILOVER_STATUS_CODES} = @${PREFIX_NAME}_failover;
        }
${HEALTH_FAILOVER}

        rewrite ^${LOC_PATH}(.*)\$ /\$1 break;
        proxy_pass \$${PREFIX_NAME}_backend_url;

        # HTTPS 上游：启用 SNI
        proxy_ssl_server_name on;
        proxy_set_header Host \$${PREFIX_NAME}_backend_host;
        proxy_set_header X-Forwarded-Host \$host;
        proxy_set_header X-Original-Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
${GEEK_BLOCK}
        # 超时配置（快速失败以便切 failover）
        proxy_connect_timeout 5s;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;

    }

    # ============ 反向代理 - ${LOC_PATH} Failover ============
    location @${PREFIX_NAME}_failover {
        rewrite ^${LOC_PATH}(.*)\$ /\$1 break;
        proxy_pass \$${PREFIX_NAME}_fb_url;

        # HTTPS 上游：启用 SNI
        proxy_ssl_server_name on;
        proxy_set_header Host \$${PREFIX_NAME}_fb_host;
        proxy_set_header X-Forwarded-Host \$host;
        proxy_set_header X-Original-Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
${GEEK_BLOCK}
        # 超时配置
        proxy_connect_timeout 5s;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }"
}

# ============================================================
# AIUI origins must be DNS names without credentials, paths, query strings or
# nginx variables. Validate before passing them to the shared shell generator.
valid_aiui_origin() {
  case "$1" in
    https://*) hostname=${1#https://} ;;
    *) return 1 ;;
  esac
  case "$hostname" in
    ''|*[!a-z0-9.-]*|.*|*.|*..*|-*|*-|*.-*|*-.*) return 1 ;;
  esac
  [ "${#hostname}" -le 253 ] && printf '%s\n' "$hostname" | awk -F. '
    NF < 2 { exit 1 }
    { for (i = 1; i <= NF; i++) if (length($i) > 63) exit 1 }'
}

aiui_proxy() {
  printf '%s\n' "
        proxy_pass \$aiui_$1_url\$request_uri;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$aiui_upgrade;
        proxy_set_header Connection \$aiui_connection;
        proxy_next_upstream off;
        proxy_ssl_server_name on;
        proxy_ssl_name \$aiui_$1_host;
        proxy_ssl_verify on;
        proxy_ssl_verify_depth 4;
        proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
        proxy_set_header Host \$aiui_$1_host;
        proxy_set_header Authorization \$http_authorization;
        proxy_set_header X-AIUI-Service-Key \"\";
        proxy_set_header Cookie \"\";
        proxy_hide_header Set-Cookie;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache off;
        proxy_connect_timeout 5s;
        proxy_read_timeout 20s;
        proxy_send_timeout 20s;"
}

generate_aiui_config() {
  AIUI_LOCATIONS=""
  # The shared frontend stack has a dedicated develop service. Only that
  # exact upstream pair defaults on. Setting both AIUI URLs empty disables it.
  if [ -z "${APP_AIUI_1_URL+x}${APP_AIUI_2_URL+x}" ] &&
     [ "${APP_API_1_URL:-}" = "https://api.d.b0.01xr.com" ] &&
     [ "${APP_API_2_URL:-}" = "https://api.d.b1.01xr.com" ]; then
    APP_AIUI_1_URL="https://aiui.d.b0.01xr.com"
    APP_AIUI_2_URL="https://aiui.d.b1.01xr.com"
  fi
  if [ -z "${APP_AIUI_1_URL:-}${APP_AIUI_2_URL:-}" ]; then return; fi
  if ! valid_aiui_origin "${APP_AIUI_1_URL:-}" ||
     ! valid_aiui_origin "${APP_AIUI_2_URL:-}" ||
     [ "$APP_AIUI_1_URL" = "$APP_AIUI_2_URL" ]; then
    echo "[entrypoint] WARNING: AIUI disabled, configure two distinct HTTPS origins" >&2
    return
  fi
  # Derive SNI and Host from the validated origins. Never use a third backend.
  APP_AIUI_1_HOST="" APP_AIUI_2_HOST="" APP_AIUI_1_WEIGHT="" APP_AIUI_2_WEIGHT="" APP_AIUI_3_URL="" \
    generate_lb_config "APP_AIUI" "/api-aiui/v1/" "aiui" "no"
  # Only the exact query-free public classroom reader supports a WebSocket.
  LB_HTTP_BLOCK="${LB_HTTP_BLOCK}
map \"\$request_method:\$request_uri:\$http_upgrade\" \$aiui_upgrade {
    default \"\";
    \"~^GET:/api-aiui/v1/classroom/[0-9a-f]{32}:(?i:websocket)\$\" websocket;
}
map \$aiui_upgrade \$aiui_connection {
    default close;
    websocket upgrade;
}
"
  # AIX envelope: 4-byte length + 400000 bytes of JSON + 2 MiB of binary.
  # The service separately enforces each component limit.
  AIUI_LOCATIONS="
    location ^~ /api-aiui/v1/ {
        if (\$host !~ ^(d[.])?dev[.]xrugc[.]com\$) { return 404; }
        client_max_body_size 2497156;
        proxy_intercept_errors on;
        if (\$request_method = GET) {
            error_page 502 503 504 = @aiui_failover;
        }
$(aiui_proxy backend)
    }

    location @aiui_failover {
        proxy_intercept_errors off;
$(aiui_proxy fb)
    }"
}

# generate_iam_authz_subject_binding_probe_location
#   Develop-only IAM AuthZ probe route pinned to the canonical xrteeth API.
#
# The ordinary /api/ route may distribute traffic across multiple backends.
# A one-shot subject-binding proof must not randomly cross that boundary, so
# this exact route deliberately has no split_clients or failover behavior.
# It is generated only when APP_API_1 is the reviewed Develop xrteeth origin.
# ============================================================
generate_iam_authz_subject_binding_probe_location() {
  # A deny-only location is always present. Without it, the reserved path
  # would fall through to the ordinary /api/ pool while this control is off.
  IAM_AUTHZ_SUBJECT_BINDING_PROBE_LOCATION="
    # ============ IAM AuthZ subject-binding probe (default-off tombstone) ============
    location = /api/iam-authz-subject-binding-probe {
        return 404;
    }

    location ^~ /api/iam-authz-subject-binding-probe {
        return 404;
    }"

  if [ "${APP_IAM_AUTHZ_SUBJECT_BINDING_PROBE_ENABLED:-false}" != "true" ]; then
    echo "[entrypoint] IAM AuthZ subject-binding probe disabled (default-off)"
    return
  fi

  probe_url="${APP_API_1_URL:-}"
  probe_host="${APP_API_1_HOST:-}"
  if [ -z "$probe_url" ]; then
    echo "[entrypoint] IAM AuthZ subject-binding probe disabled: APP_API_1_URL is missing"
    return
  fi

  normalized_probe_url=$(printf '%s' "$probe_url" | sed 's|/*$||')
  derived_probe_host=$(printf '%s' "$normalized_probe_url" | sed -E 's|https?://||' | sed 's|/.*||' | sed 's|:.*||')
  if [ -z "$probe_host" ]; then
    probe_host="$derived_probe_host"
  fi

  if [ "$normalized_probe_url" != "https://api.d.xrteeth.com" ] || \
     [ "$probe_host" != "api.d.xrteeth.com" ]; then
    echo "[entrypoint] IAM AuthZ subject-binding probe disabled: APP_API_1 is not the reviewed Develop xrteeth origin"
    return
  fi

  echo "[entrypoint] IAM AuthZ subject-binding probe pinned to APP_API_1 (no load balancing or failover)"
  IAM_AUTHZ_SUBJECT_BINDING_PROBE_LOCATION="
    # ============ Develop IAM AuthZ subject-binding one-shot probe ============
    location = /api/iam-authz-subject-binding-probe {
        if (\$host != \"d.dev.xrugc.com\") {
            return 404;
        }
        if (\$request_method != \"GET\") {
            return 404;
        }
        if (\$request_uri != \"/api/iam-authz-subject-binding-probe?iamAuthzProbe=wp3-subject-binding-v1\") {
            return 404;
        }

        set \$iam_authz_probe_backend \"${normalized_probe_url}/v1/organization/list?iamAuthzProbe=wp3-subject-binding-v1\";
        proxy_pass \$iam_authz_probe_backend;

        proxy_ssl_server_name on;
        proxy_ssl_name ${probe_host};
        proxy_set_header Host ${probe_host};
        proxy_set_header Authorization \$http_authorization;
        proxy_set_header X-Forwarded-Host \$host;
        proxy_set_header X-Original-Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header X-GEEK-Proxy \"true\";
        proxy_set_header X-GEEK-Real-IP \$remote_addr;
        proxy_set_header X-GEEK-Source \"nginx\";

        client_max_body_size 50m;
        proxy_connect_timeout 5s;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
        proxy_cache off;
        proxy_next_upstream off;
        proxy_intercept_errors off;
    }

    # Reject suffixes and trailing slashes locally instead of falling through
    # to the ordinary /api/ load-balanced location.
    location ^~ /api/iam-authz-subject-binding-probe {
        return 404;
    }"
}

# JSON 编码函数（不依赖 Python）
# 如果输入为空，返回 null；否则返回 JSON 字符串
json_encode() {
  if [ -z "$1" ]; then
    echo "null"
  else
    echo "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | awk '{printf "\"%s\"", $0}'
  fi
}

# --- 1. 生成 API 负载均衡配置 ---
generate_lb_config "APP_API" "/api/" "api" "yes"
generate_iam_authz_subject_binding_probe_location
API_LOCATIONS="${IAM_AUTHZ_SUBJECT_BINDING_PROBE_LOCATION}${CHAIN_RESULT}"

# --- 2. 生成统一认证 API 负载均衡配置 ---
generate_lb_config "APP_AUTH" "/api-auth/" "auth" "yes"
AUTH_LOCATIONS="$CHAIN_RESULT"

generate_aiui_config

# --- 3. 生成配置 API 负载均衡配置 ---
# api-config 鉴权依赖 system-admin 版本和主站 Host 上下文；线上双后端滚动期间，
# 旧实例可能误判有效 token 为 401，因此这里对 401 做一次环形 failover。
generate_lb_config "APP_CONFIG" "/api-config/" "config" "yes" "401 502 503 504"
CONFIG_LOCATIONS="$CHAIN_RESULT"

# --- 4. 生成 resolver 配置 ---
RESOLVER_SERVERS="${APP_RESOLVER:-8.8.8.8 223.5.5.5}"
RESOLVER_BLOCK="resolver ${RESOLVER_SERVERS} valid=30s ipv6=off;
resolver_timeout 5s;"
echo "[entrypoint] DNS resolver: ${RESOLVER_SERVERS} (valid=30s)"

# --- 5. 用 envsubst 处理其他 APP_ 变量（文档 API 等）---
# 排除编号变量（APP_API_N_*、APP_AUTH_N_*、APP_CONFIG_N_*）和 APP_RESOLVER，只替换其余 APP_ 变量
VARS=$(env | grep '^APP_' | grep -v '^APP_API_[0-9]' | grep -v '^APP_AUTH_[0-9]' | grep -v '^APP_AIUI_[0-9]' | grep -v '^APP_CONFIG_[0-9]' | grep -v '^APP_RESOLVER' | sed 's/=.*//' | sed 's/^/\$/' | tr '\n' ' ')
if [ -n "$VARS" ]; then
  envsubst "$VARS" < "$TEMPLATE" > "$OUTPUT"
else
  cp "$TEMPLATE" "$OUTPUT"
fi

# --- 6. 注入动态生成的配置块 ---
inject_locations() {
  PLACEHOLDER="$1"
  CONTENT="$2"
  if [ -n "$CONTENT" ]; then
    LOC_FILE=$(mktemp)
    printf '%s' "$CONTENT" > "$LOC_FILE"
    awk -v file="$LOC_FILE" -v marker="$PLACEHOLDER" '
      $0 ~ marker {
        while ((getline line < file) > 0) print line
        close(file)
        next
      }
      { print }
    ' "$OUTPUT" > "${OUTPUT}.tmp"
    mv "${OUTPUT}.tmp" "$OUTPUT"
    rm -f "$LOC_FILE"
  fi
}

# 注入 http 层级配置（resolver + split_clients + map）
inject_locations "# __RESOLVER__" "$RESOLVER_BLOCK"
inject_locations "# __LB_HTTP_BLOCK__" "$LB_HTTP_BLOCK"

# 注入 server 层级配置（location 块）
inject_locations "# __API_LOCATIONS__" "$API_LOCATIONS"
inject_locations "# __AUTH_LOCATIONS__" "$AUTH_LOCATIONS"
inject_locations "# __AIUI_LOCATIONS__" "$AIUI_LOCATIONS"
inject_locations "# __CONFIG_LOCATIONS__" "$CONFIG_LOCATIONS"

echo "[entrypoint] Nginx config generated at $OUTPUT"

# --- 7. 替换 plugins.json 中的插件 URL 占位符 ---
PLUGINS_FILE="/usr/share/nginx/html/config/plugins.json"
if [ -f "$PLUGINS_FILE" ]; then
  echo "[entrypoint] Substituting plugin URLs in $PLUGINS_FILE"
  echo "[entrypoint]   PLUGIN_USER_MANAGEMENT_URL=${PLUGIN_USER_MANAGEMENT_URL:-<not set>}"
  echo "[entrypoint]   PLUGIN_SYSTEM_ADMIN_URL=${PLUGIN_SYSTEM_ADMIN_URL:-<not set>}"
  envsubst '$PLUGIN_USER_MANAGEMENT_URL $PLUGIN_SYSTEM_ADMIN_URL' \
    < "$PLUGINS_FILE" > "${PLUGINS_FILE}.tmp" && mv "${PLUGINS_FILE}.tmp" "$PLUGINS_FILE"
fi

# --- 8. 生成运行时环境变量注入文件 ---
ENV_JS="/usr/share/nginx/html/__env.js"
echo "[entrypoint] Generating runtime env injection at $ENV_JS"
WEBMCP_DEV_ENABLED_JSON=$(json_encode "${APP_WEBMCP_DEV_ENABLED:-false}")
BLOCKLY_URL_JSON=$(json_encode "${APP_BLOCKLY_URL:-}")
EDITOR_URL_JSON=$(json_encode "${APP_EDITOR_URL:-}")
AUTH_PROVIDER_JSON=$(json_encode "${AUTH_PROVIDER:-}")
VITE_AUTH_PROVIDER_JSON=$(json_encode "${VITE_AUTH_PROVIDER:-${AUTH_PROVIDER:-}}")
VITE_APP_AUTH_API_JSON=$(json_encode "${VITE_APP_AUTH_API:-}")
VITE_APP_WECHAT_AUTH_API_JSON=$(json_encode "${VITE_APP_WECHAT_AUTH_API:-${WECHAT_AUTH_API:-}}")
IDENTITY_OIDC_BRIDGE_ENABLED_JSON=$(json_encode "${IDENTITY_OIDC_BRIDGE_ENABLED:-${VITE_IDENTITY_OIDC_BRIDGE_ENABLED:-}}")
IDENTITY_OIDC_CLIENT_ID_JSON=$(json_encode "${IDENTITY_OIDC_CLIENT_ID:-${VITE_IDENTITY_OIDC_CLIENT_ID:-}}")
IDENTITY_OIDC_REDIRECT_URI_JSON=$(json_encode "${IDENTITY_OIDC_REDIRECT_URI:-${VITE_IDENTITY_OIDC_REDIRECT_URI:-}}")
IDENTITY_OIDC_SCOPE_JSON=$(json_encode "${IDENTITY_OIDC_SCOPE:-${VITE_IDENTITY_OIDC_SCOPE:-}}")
cat > "$ENV_JS" <<EOF
window.__ENV__ = {
  WEBMCP_DEV_ENABLED: ${WEBMCP_DEV_ENABLED_JSON},
  BLOCKLY_URL: ${BLOCKLY_URL_JSON},
  EDITOR_URL: ${EDITOR_URL_JSON},
  AUTH_PROVIDER: ${AUTH_PROVIDER_JSON},
  VITE_AUTH_PROVIDER: ${VITE_AUTH_PROVIDER_JSON},
  VITE_APP_AUTH_API: ${VITE_APP_AUTH_API_JSON},
  VITE_APP_WECHAT_AUTH_API: ${VITE_APP_WECHAT_AUTH_API_JSON},
  IDENTITY_OIDC_BRIDGE_ENABLED: ${IDENTITY_OIDC_BRIDGE_ENABLED_JSON},
  IDENTITY_OIDC_CLIENT_ID: ${IDENTITY_OIDC_CLIENT_ID_JSON},
  IDENTITY_OIDC_REDIRECT_URI: ${IDENTITY_OIDC_REDIRECT_URI_JSON},
  IDENTITY_OIDC_SCOPE: ${IDENTITY_OIDC_SCOPE_JSON}
};
EOF
echo "[entrypoint] Runtime env: BLOCKLY_URL=${APP_BLOCKLY_URL:-<not set>}, EDITOR_URL=${APP_EDITOR_URL:-<not set>}, AUTH_PROVIDER=${AUTH_PROVIDER:-<not set>}, VITE_AUTH_PROVIDER=${VITE_AUTH_PROVIDER:-<not set>}, VITE_APP_AUTH_API=${VITE_APP_AUTH_API:-<not set>}, VITE_APP_WECHAT_AUTH_API=${VITE_APP_WECHAT_AUTH_API:-${WECHAT_AUTH_API:-<not set>}}, IDENTITY_OIDC_BRIDGE_ENABLED=${IDENTITY_OIDC_BRIDGE_ENABLED:-${VITE_IDENTITY_OIDC_BRIDGE_ENABLED:-<not set>}}"
echo "[entrypoint] Unity runtime: built-in /webgl-preview/active.json"

INDEX_HTML="/usr/share/nginx/html/index.html"
ENV_JS_VERSION=$(date +%s)
if [ -f "$INDEX_HTML" ]; then
  echo "[entrypoint] Updating runtime env cache-busting query in $INDEX_HTML (v=$ENV_JS_VERSION)"
  sed -i "s#src=\"/__env\\.js[^\"]*\"#src=\"/__env.js?v=${ENV_JS_VERSION}\"#g" "$INDEX_HTML"
fi

# --- 9. 启动 nginx ---
exec nginx -g 'daemon off;'
