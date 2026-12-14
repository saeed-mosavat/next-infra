local routes = Map.new("/routing/routes.map", Map._str)

local function active_deadline(key, release, now)
    local expires = tonumber(routes:lookup(key .. release))
    return expires ~= nil and (expires == 0 or now < expires)
end

local function header(headers, name)
    local values = headers[name]
    if values == nil then return nil, false end
    if values[1] ~= nil or values[0] == nil or values[0] == "" then return nil, true end
    return values[0], false
end

local function decode_query(value)
    return value:gsub("%+", " "):gsub("%%(%x%x)", function(hex) return string.char(tonumber(hex, 16)) end)
end

local function deployment_query(query)
    local deployment
    for part in string.gmatch(query or "", "[^&]+") do
        local key, value = string.match(part, "^([^=]+)=?(.*)$")
        if key and decode_query(key) == "dpl" then
            if deployment or value == "" then return nil, true end
            deployment = decode_query(value)
        end
    end
    return deployment, false
end

local function reject(txn, status, message, recover)
    local headers = { ["cache-control"] = { "no-store" }, ["content-type"] = { "text/plain" } }
    if recover then headers["x-routing-recovery"] = { "reload" } end
    txn:done(txn:reply({ status = status, headers = headers, body = message .. "\n" }))
end

core.register_action("sanitize_forwarding", { "http-req" }, function(txn)
    local headers = txn.http:req_get_headers()
    local host, bad_host = header(headers, "host")
    if not host or bad_host then return reject(txn, 400, "Expected one Host header", false) end
    local port = host:match(":(%d+)$") or "80"
    if tonumber(port) < 1 or tonumber(port) > 65535 then return reject(txn, 400, "Invalid Host port", false) end

    for name in pairs(headers) do
        if name == "forwarded" or name:sub(1, 12) == "x-forwarded-" then txn.http:req_del_header(name) end
    end
    txn.http:req_set_header("x-forwarded-for", txn.sf:src())
    txn.http:req_set_header("x-forwarded-host", host)
    txn.http:req_set_header("x-forwarded-port", port)
    txn.http:req_set_header("x-forwarded-proto", "http")
end)

local function select_asset(path, deployment, now)
    path = path:gsub("%%(%x%x)", function(hex) return "%" .. string.upper(hex) end)
    path = path:gsub("%[", "%%5B"):gsub("%]", "%%5D")
    local candidates = routes:lookup("asset:" .. path)
    if not candidates then return nil end
    local release = deployment and routes:lookup("deployment:" .. deployment)
    if deployment and not release then return nil end
    local chosen
    for owner in string.gmatch(candidates, "[^,]+") do
        if (not release or release == owner) and active_deadline("assets-until:", owner, now) then
            if chosen then return nil end
            chosen = owner
        end
    end
    return chosen
end

core.register_action("route_release", { "http-req" }, function(txn)
    local now = os.time()
    local path = txn.sf:path() or ""
    local headers = txn.http:req_get_headers()
    local method = txn.sf:method()
    local safe = method == "GET" or method == "HEAD"
    local action = headers["next-action"] ~= nil
    local action_id, bad_action = header(headers, "next-action")
    bad_action = bad_action or (action_id and action_id:find(",", 1, true))
    local flight = headers["rsc"] ~= nil or headers["next-router-prefetch"] ~= nil or headers["next-router-segment-prefetch"] ~= nil
    local deployment, bad_header = header(headers, "x-deployment-id")

    if string.sub(path, 1, 14) == "/_next/static/" then
        local query, bad_query = deployment_query(txn.sf:query())
        local conflict = bad_header or bad_query or (deployment and query and deployment ~= query)
        local owner = not conflict and safe and select_asset(path, deployment or query, now)
        if not owner then return reject(txn, 404, "No matching retained asset", false) end
        txn:set_var("txn.release", "release_" .. owner)
        return
    end

    local pages_data = string.sub(path, 1, 12) == "/_next/data/"
    local build = string.match(path, "^/_next/data/([^/]+)/.+%.json$")
    local deployment_release = deployment and routes:lookup("deployment:" .. deployment)
    local build_release = build and routes:lookup("build:" .. build)
    local owner = deployment_release or build_release
    if bad_header or bad_action or (deployment and not deployment_release) or (pages_data and not build_release)
        or (deployment_release and build_release and deployment_release ~= build_release)
        or (action and (method ~= "POST" or not deployment_release)) or (flight and not deployment_release)
        or (owner and not active_deadline("execution-until:", owner, now)) then
        return reject(txn, 409, "Release affinity is unavailable", safe and not action)
    end

    owner = owner or routes:lookup("active")
    if not owner then return reject(txn, 503, "No active release", false) end
    txn:set_var("txn.release", "release_" .. owner)
end)
