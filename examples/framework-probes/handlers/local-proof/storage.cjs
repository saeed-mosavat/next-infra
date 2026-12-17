const sequence = `
local function advance()
  redis.call('INCR', KEYS[2])
  return tonumber(redis.call('GET', KEYS[2]))
end
`

// A tag history starts with a generation floor. Recreating a lost history
// raises the floor, so old payloads cannot look uninvalidated after recovery.
const history = `
local function read_history(tag)
  local raw = redis.call('GET', tag)
  if not raw then return nil end
  local ok, value = pcall(cjson.decode, raw)
  if not ok or type(value) ~= 'table' or type(value.floor) ~= 'number' or type(value.events) ~= 'table' then
    return nil
  end
  return value
end
`

exports.read = `${history}
local epoch = redis.call('GET', KEYS[2]) or '0'
if redis.call('HGET', KEYS[1], 'epoch') ~= epoch then return {'miss'} end
local generation = tonumber(redis.call('HGET', KEYS[1], 'generation'))
if not generation then return {'miss'} end
local size = redis.call('HSTRLEN', KEYS[1], 'body')
if size == 0 or size > tonumber(ARGV[1]) then return {'invalid'} end
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local stale = false
local function inspect(tag, required)
  local item = read_history(tag)
  if not item then return required end
  if generation < item.floor then return true end
  for _, event in ipairs(item.events) do
    if event[1] > generation then
      if event[2] >= 0 and event[2] <= now then return true end
      stale = true
    end
  end
  return false
end
local raw_tags = redis.call('HGET', KEYS[1], 'tags')
local valid, tags = pcall(cjson.decode, raw_tags or '')
if not valid or type(tags) ~= 'table' or #tags > 64 then return {'invalid'} end
for _, tag in ipairs(tags) do
  if inspect(tag, true) then return {'miss'} end
end
-- Next supplies implicit path tags on fetch reads. A history found for an
-- additional read-time tag can make an older entry ineligible.
for index = 3, #KEYS do
  if inspect(KEYS[index], false) then return {'miss'} end
end
local state = stale and 'stale' or 'hit'
return {state, redis.call('HGET', KEYS[1], 'body')}
`

const snapshot = `
local function observed()
  return cjson.encode({redis.call('GET', KEYS[2]) or '0',
    redis.call('GET', KEYS[3]) or '0',
    redis.call('HGET', KEYS[1], 'publication') or '0'})
end
`

exports.reserve = `${snapshot}
return redis.call('SET', KEYS[4], observed(), 'NX', 'PX', tonumber(ARGV[1]))
`

exports.referenced = `
local body = redis.call('HGET', KEYS[1], 'body') or ''
local pointer = '2:' .. ARGV[1] .. ':'
if string.sub(body, 1, #pointer) == pointer then return 1 end
return redis.call('EXISTS', KEYS[2])
`

exports.write = `${sequence}${history}${snapshot}
if string.sub(ARGV[1], 1, 2) == '2:' then
  if redis.call('GET', KEYS[4]) ~= observed() then return -1 end
  redis.call('DEL', KEYS[4])
end
local generation = tonumber(redis.call('GET', KEYS[2]) or '0')
local tags = {}
for index = 5, #KEYS do
  local tag = KEYS[index]
  if not read_history(tag) then
    generation = advance()
    redis.call('SET', tag, cjson.encode({floor = generation, events = {}}))
  end
  tags[#tags + 1] = tag
end
local epoch = redis.call('GET', KEYS[3]) or '0'
redis.call('HSET', KEYS[1], 'epoch', epoch, 'generation', generation,
  'tags', cjson.encode(tags), 'body', ARGV[1], 'publication', ARGV[3])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
return generation
`

exports.expire = `${sequence}${history}
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local expire_in = tonumber(ARGV[1])
local expires_at = expire_in < 0 and -1 or now + expire_in
local generation = advance()
for index = 3, #KEYS do
  local tag = KEYS[index]
  local item = read_history(tag) or {floor = generation, events = {}}
  local events = item.events
  if #events >= 32 then
    item.floor = events[1][1]
    table.remove(events, 1)
  end
  events[#events + 1] = {generation, expires_at}
  redis.call('SET', tag, cjson.encode(item))
end
redis.call('SET', KEYS[1], generation, 'EX', 300)
return generation
`
