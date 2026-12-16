// MIT License. Swift 5+. Fixed-capacity Magic Container, no generation protection.
// A class owns the arrays uniquely; do not expose them, which would add COW copies.
// Removed IDs are reused; dense indices/order are unstable.
// swift implementations/MagicContainer.swift
final class MagicContainer<Value> {
    private var sparse: [Int]
    private var ids: [Int]
    private var data: [Value] = []
    let capacity: Int
    var count: Int { data.count }
    init(capacity: Int) {
        precondition(capacity >= 0, "negative capacity")
        self.capacity = capacity
        sparse = Array(0..<capacity)
        ids = Array(0..<capacity)
        data.reserveCapacity(capacity)
    }
    func contains(_ id: Int) -> Bool {
        id >= 0 && id < capacity && sparse[id] < count
    }
    @discardableResult func insert(_ value: Value) -> Int? {
        guard count < capacity else { return nil }
        let id = ids[count]
        data.append(value)
        return id
    }
    func get(_ id: Int) -> Value? {
        guard contains(id) else { return nil }
        return .some(data[sparse[id]])
    }
    @discardableResult func erase(_ id: Int) -> Bool {
        guard contains(id) else { return false }
        let d = sparse[id], last = count - 1, moved = ids[last]
        data[d] = data[last]
        ids[d] = moved
        ids[last] = id
        sparse[moved] = d
        sparse[id] = last
        data.removeLast()
        return true
    }
    // Avoid structural edits from inside body. Value copying follows Value's semantics.
    func forEach(_ body: (Int, Value) -> Void) {
        for d in 0..<count { body(ids[d], data[d]) }
    }
}
func smokeTest() {
    let p = MagicContainer<Int>(capacity: 3)
    let a = p.insert(10)!, b = p.insert(20)!, c = p.insert(30)!
    precondition(a == 0 && b == 1 && c == 2 && p.insert(99) == nil)
    precondition(p.erase(b) && !p.contains(b) && p.get(c) == 30)
    precondition(p.insert(40) == b && p.get(b) == 40)
    precondition(!p.erase(99) && !p.erase(-1) && p.erase(c))
    var values: [Int] = []
    p.forEach { _, value in values.append(value) }
    precondition(values == [10, 40])
    let zero = MagicContainer<Int>(capacity: 0)
    precondition(zero.insert(1) == nil && !zero.erase(0))
    print("PASS: IDs 0,1,2; erase 1; reuse 1; dense [10,40]")
}
smokeTest()
