// MIT License. Kotlin/JVM. Fixed-capacity Magic Container; non-null payloads.
// Stable live IDs, unstable dense order, and immediate raw-ID reuse.
// kotlinc implementations/MagicContainer.kt -include-runtime -d /tmp/pool.jar
// java -jar /tmp/pool.jar
class MagicContainer<T : Any>(val capacity: Int) {
    private val sparse: IntArray
    private val ids: IntArray
    private val data: ArrayList<T>
    init {
        require(capacity >= 0) { "negative capacity" }
        sparse = IntArray(capacity) { it }
        ids = IntArray(capacity) { it }
        data = ArrayList(capacity)
    }
    val size: Int get() = data.size
    fun contains(id: Int): Boolean = id >= 0 && id < capacity && sparse[id] < size
    fun insert(value: T): Int? {
        if (size == capacity) return null
        val id = ids[size]
        data.add(value)
        return id
    }
    fun get(id: Int): T? = if (contains(id)) data[sparse[id]] else null
    fun erase(id: Int): Boolean {
        if (!contains(id)) return false
        val d = sparse[id]
        val last = size - 1
        val moved = ids[last]
        data[d] = data[last]
        ids[d] = moved
        ids[last] = id
        sparse[moved] = d
        sparse[id] = last
        data.removeAt(last)
        return true
    }
    // O(n) snapshot of references; generic objects themselves are not copied.
    fun valuesSnapshot(): List<T> = data.toList()
}
fun main() {
    val p = MagicContainer<Int>(3)
    val a = p.insert(10)!!; val b = p.insert(20)!!; val c = p.insert(30)!!
    check(a == 0 && b == 1 && c == 2 && p.insert(99) == null)
    check(p.erase(b) && !p.contains(b) && p.get(c) == 30)
    check(p.insert(40) == b && p.get(b) == 40)
    check(!p.erase(99) && !p.erase(-1) && p.erase(c))
    check(p.valuesSnapshot() == listOf(10, 40))
    val zero = MagicContainer<Int>(0)
    check(zero.insert(1) == null && !zero.erase(0))
    println("PASS: IDs 0,1,2; erase 1; reuse 1; dense [10,40]")
}
