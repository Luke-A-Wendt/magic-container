// MIT License. Java 11+. Fixed-capacity Magic Container; reference-valued payloads.
// No generations: an erased ID may name a new occupant after reuse.
// javac implementations/MagicContainer.java && java -cp implementations MagicContainer
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.OptionalInt;

public final class MagicContainer<T> {
    private final int[] sparse, ids;
    private final ArrayList<T> data;
    public MagicContainer(int capacity) {
        if (capacity < 0) throw new IllegalArgumentException("negative capacity");
        sparse = new int[capacity]; ids = new int[capacity];
        data = new ArrayList<>(capacity);
        for (int i = 0; i < capacity; i++) sparse[i] = ids[i] = i;
    }
    public int size() { return data.size(); }
    public int capacity() { return ids.length; }
    public boolean contains(int id) {
        return id >= 0 && id < sparse.length && sparse[id] < data.size();
    }
    // Null is disallowed so Optional.empty unambiguously means absent.
    public OptionalInt insert(T value) {
        Objects.requireNonNull(value, "null payload");
        if (size() == capacity()) return OptionalInt.empty();
        int id = ids[size()]; data.add(value); return OptionalInt.of(id);
    }
    public Optional<T> get(int id) {
        return contains(id) ? Optional.of(data.get(sparse[id])) : Optional.empty();
    }
    public boolean erase(int id) {
        if (!contains(id)) return false;
        int d = sparse[id], last = size() - 1, moved = ids[last];
        data.set(d, data.get(last));
        ids[d] = moved; ids[last] = id;
        sparse[moved] = d; sparse[id] = last;
        data.remove(last); // Tail removal, never shifts the live suffix.
        return true;
    }
    // Live read-only view; structural mutation invalidates its iterators.
    public List<T> values() { return Collections.unmodifiableList(data); }
    private static void check(boolean condition) {
        if (!condition) throw new AssertionError("smoke test failed");
    }
    public static void main(String[] args) {
        MagicContainer<Integer> p = new MagicContainer<>(3);
        int a = p.insert(10).getAsInt(), b = p.insert(20).getAsInt(), c = p.insert(30).getAsInt();
        check(a == 0 && b == 1 && c == 2 && !p.insert(99).isPresent());
        check(p.erase(b) && !p.contains(b) && p.get(c).get() == 30);
        check(p.insert(40).getAsInt() == b && p.get(b).get() == 40);
        check(!p.erase(99) && !p.erase(-1) && p.erase(c));
        check(p.values().equals(List.of(10, 40)));
        MagicContainer<Integer> zero = new MagicContainer<>(0);
        check(!zero.insert(1).isPresent() && !zero.erase(0));
        System.out.println("PASS: IDs 0,1,2; erase 1; reuse 1; dense [10,40]");
    }
}
