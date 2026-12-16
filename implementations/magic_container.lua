-- Lua 5.3+. Public IDs and stored dense indices are ZERO-based.
-- Lua array storage is 1-based: sparse[ids[i] + 1] == i - 1.
-- Stable live IDs, unstable order. Deleted IDs are recyclable (no generations).
-- Nil is reserved for unused payload entries and cannot be inserted.
-- Tables store references/values with VM-specific allocation behavior.
local MagicContainer = {}
MagicContainer.__index = MagicContainer

local function is_integer(value)
    return type(value) == "number" and value == math.floor(value)
        and value ~= math.huge and value ~= -math.huge
end

function MagicContainer.new(capacity)
    assert(is_integer(capacity) and capacity >= 0, "invalid capacity")
    local self = setmetatable({_capacity = capacity, _n = 0,
        _ids = {}, _sparse = {}, _data = {}}, MagicContainer)
    for i = 1, capacity do
        self._ids[i], self._sparse[i] = i - 1, i - 1
    end
    return self
end

function MagicContainer:size() return self._n end
function MagicContainer:capacity() return self._capacity end

function MagicContainer:contains(id)
    return is_integer(id) and id >= 0 and id < self._capacity
        and self._sparse[id + 1] < self._n
end

function MagicContainer:insert(value)
    assert(value ~= nil, "nil is not a storable payload")
    assert(self._n < self._capacity, "pool is full")
    local id = self._ids[self._n + 1]
    self._data[self._n + 1] = value
    self._n = self._n + 1
    return id
end

function MagicContainer:get(id)
    assert(self:contains(id), "ID is not live")
    return self._data[self._sparse[id + 1] + 1]
end

function MagicContainer:erase(id)
    if not self:contains(id) then return false end
    local dense, last = self._sparse[id + 1], self._n - 1
    local moved = self._ids[last + 1]
    if dense ~= last then self._data[dense + 1] = self._data[last + 1] end
    self._ids[dense + 1], self._ids[last + 1] = moved, id
    self._sparse[moved + 1], self._sparse[id + 1] = dense, last
    self._data[last + 1] = nil
    self._n = last
    return true
end

function MagicContainer:values()
    local copy = {}
    for i = 1, self._n do copy[i] = self._data[i] end
    return copy -- O(n) snapshot.
end

function MagicContainer:each()
    local i = 0
    return function()
        i = i + 1
        if i <= self._n then return i - 1, self._data[i] end
    end -- for dense_index, value in pool:each() do ... end
end

if ... == nil then
    local p = MagicContainer.new(3)
    local a, b, c = p:insert("A"), p:insert("B"), p:insert("C")
    assert(a == 0 and b == 1 and c == 2)
    assert(p:erase(b) and table.concat(p:values()) == "AC")
    assert(p:get(c) == "C" and not p:contains(b))
    assert(p:insert("D") == b and table.concat(p:values()) == "ACD")
    assert(p:erase(c) and table.concat(p:values()) == "AD")
    assert(not p:erase(c) and not p:erase(-1))
    assert(not pcall(function() MagicContainer.new(0):insert("X") end))
    print("Lua MagicContainer smoke test passed")
end
return MagicContainer
