# Julia 1.9+. Public IDs and dense-index VALUES are ZERO-based.
# The arrays themselves are 1-based: sparse[ids[i] + 1] == i - 1.
# Swap-and-pop changes order; remaining live IDs continue to resolve.
# Deleted IDs are recyclable: a stale ID can alias a later value.
# Vector push! is amortized O(1); reserve storage for predictable allocation.
mutable struct MagicContainer{T}
    capacity::Int
    ids::Vector{Int}
    sparse::Vector{Int}
    data::Vector{T}
end

function MagicContainer{T}(capacity::Integer) where T
    (capacity isa Bool || capacity < 0) && throw(ArgumentError("invalid capacity"))
    cap = Int(capacity)
    ids = collect(0:(cap - 1))
    MagicContainer{T}(cap, ids, copy(ids), T[])
end

Base.length(p::MagicContainer) = length(p.data)
Base.eltype(::Type{MagicContainer{T}}) where T = T
Base.iterate(p::MagicContainer, state...) = iterate(p.data, state...)

pool_contains(p::MagicContainer, id) = id isa Integer && !(id isa Bool) &&
    0 <= id < p.capacity && p.sparse[id + 1] < length(p)

function pool_insert!(p::MagicContainer{T}, value::T) where T
    length(p) == p.capacity && throw(OverflowError("pool is full"))
    id = p.ids[length(p) + 1]
    push!(p.data, value)
    id
end

function pool_get(p::MagicContainer, id)
    pool_contains(p, id) || throw(KeyError(id))
    p.data[p.sparse[id + 1] + 1]
end

function pool_erase!(p::MagicContainer, id)
    pool_contains(p, id) || return false
    dense, last = p.sparse[id + 1], length(p) - 1
    moved = p.ids[last + 1]
    if dense != last
        p.data[dense + 1] = p.data[last + 1]
    end
    p.ids[dense + 1], p.ids[last + 1] = moved, id
    p.sparse[moved + 1], p.sparse[id + 1] = dense, last
    pop!(p.data)
    true
end

dense_values(p::MagicContainer) = copy(p.data) # O(n) snapshot; iterate p to avoid it.

if abspath(PROGRAM_FILE) == @__FILE__
    p = MagicContainer{String}(3)
    a, b, c = (pool_insert!(p, v) for v in ("A", "B", "C"))
    @assert (a, b, c) == (0, 1, 2)
    @assert pool_erase!(p, b) && dense_values(p) == ["A", "C"]
    @assert pool_get(p, c) == "C" && !pool_contains(p, b)
    @assert pool_insert!(p, "D") == b && dense_values(p) == ["A", "C", "D"]
    @assert pool_erase!(p, c) && dense_values(p) == ["A", "D"]
    @assert !pool_erase!(p, c) && !pool_erase!(p, -1)
    try
        pool_insert!(MagicContainer{Int}(0), 1)
        error("zero-capacity pool accepted a value")
    catch e
        e isa OverflowError || rethrow()
    end
    println("Julia MagicContainer smoke test passed")
end
