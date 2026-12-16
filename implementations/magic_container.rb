# Fixed-capacity ID universe, packed live values, inverse permutations.
# Invariant: @sparse[@ids[i]] == i, including inactive/free entries.
# Order changes on erase. IDs remain stable only for their live lifetime.
# A deleted ID may be reused and alias a new value: add generations if needed.
# Ruby Array append is amortized O(1). Payloads are Ruby object references.
class MagicContainer
  include Enumerable
  attr_reader :capacity

  def initialize(capacity)
    raise ArgumentError, 'capacity must be a nonnegative Integer' unless capacity.is_a?(Integer) && capacity >= 0
    @capacity = capacity
    @ids = Array.new(capacity) { |i| i }
    @sparse = @ids.dup
    @data = []
  end

  def size = @data.length

  def contains?(id)
    id.is_a?(Integer) && id >= 0 && id < @capacity && @sparse[id] < size
  end

  def insert(value)
    raise RangeError, 'pool is full' if size == @capacity
    id = @ids[size]
    @data << value
    id
  end

  def get(id)
    raise KeyError, 'ID is not live' unless contains?(id)
    @data[@sparse[id]]
  end

  def erase(id)
    return false unless contains?(id)
    dense = @sparse[id]
    last = size - 1
    moved = @ids[last]
    @data[dense] = @data[last] unless dense == last
    @ids[dense], @ids[last] = moved, id
    @sparse[moved], @sparse[id] = dense, last
    @data.pop
    true
  end

  def each(&block)
    return enum_for(:each) unless block
    @data.each(&block) # Do not structurally mutate the pool during iteration.
    self
  end

  def values = @data.dup # O(n) snapshot.
end

if $PROGRAM_NAME == __FILE__
  p = MagicContainer.new(3)
  a, b, c = %w[A B C].map { |v| p.insert(v) }
  raise 'IDs' unless [a, b, c] == [0, 1, 2]
  raise 'erase' unless p.erase(b) && p.values == %w[A C]
  raise 'lookup' unless p.get(c) == 'C' && !p.contains?(b)
  raise 'reuse' unless p.insert('D') == b && p.values == %w[A C D]
  raise 'moved erase' unless p.erase(c) && p.values == %w[A D]
  raise 'invalid' if p.erase(c) || p.erase(-1)
  begin
    MagicContainer.new(0).insert('X')
    raise 'zero capacity accepted a value'
  rescue RangeError
    # Expected.
  end
  puts 'Ruby MagicContainer smoke test passed'
end
