// MIT License. .NET 8+. Fixed-capacity adaptation; no generation counters.
// Removed IDs are reused; erase changes dense order and value positions.
// dotnet run --project implementations/MagicContainer.csproj
using System;
using System.Collections.Generic;

public sealed class MagicContainer<T>
{
    private readonly int[] sparse, ids;
    private readonly List<T> data;
    public MagicContainer(int capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity));
        sparse = new int[capacity]; ids = new int[capacity];
        data = new List<T>(capacity);
        for (int i = 0; i < capacity; ++i) sparse[i] = ids[i] = i;
    }
    public int Count => data.Count;
    public int Capacity => ids.Length;
    public bool Contains(int id) => id >= 0 && id < Capacity && sparse[id] < Count;
    public int? Insert(T value)
    {
        if (Count == Capacity) return null;
        int id = ids[Count]; data.Add(value); return id;
    }
    // The bool distinguishes missing from a valid default/null payload.
    public bool TryGet(int id, out T value)
    {
        if (!Contains(id)) { value = default!; return false; }
        value = data[sparse[id]]; return true;
    }
    public bool Erase(int id)
    {
        if (!Contains(id)) return false;
        int d = sparse[id], last = Count - 1, moved = ids[last];
        data[d] = data[last];
        ids[d] = moved; ids[last] = id;
        sparse[moved] = d; sparse[id] = last;
        data.RemoveAt(last);
        return true;
    }
    // Read-only live view, not a deep copy. Do not edit structure while iterating.
    public IReadOnlyList<T> Values => data.AsReadOnly();
}
internal static class Demo
{
    private static void Check(bool ok) { if (!ok) throw new Exception("smoke test failed"); }
    public static void Main()
    {
        var p = new MagicContainer<int>(3);
        int a = p.Insert(10)!.Value, b = p.Insert(20)!.Value, c = p.Insert(30)!.Value;
        Check(a == 0 && b == 1 && c == 2 && p.Insert(99) == null);
        Check(p.Erase(b) && !p.Contains(b));
        Check(p.TryGet(c, out int v) && v == 30);
        Check(p.Insert(40) == b && p.TryGet(b, out v) && v == 40);
        Check(!p.Erase(99) && !p.Erase(-1) && p.Erase(c));
        Check(p.Count == 2 && p.Values[0] == 10 && p.Values[1] == 40);
        var zero = new MagicContainer<int>(0);
        Check(zero.Insert(1) == null && !zero.Erase(0));
        Console.WriteLine("PASS: IDs 0,1,2; erase 1; reuse 1; dense [10,40]");
    }
}
