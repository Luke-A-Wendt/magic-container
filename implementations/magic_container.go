// MIT License. Go 1.18+. Fixed-capacity Magic Container; no generation protection.
// Erase changes dense order. A removed raw ID can alias its replacement.
// go run implementations/magic_container.go
package main

import "fmt"

type MagicContainer[T any] struct {
    sparse, ids []int
    data []T
}
func NewMagicContainer[T any](capacity int) *MagicContainer[T] {
    if capacity < 0 { panic("negative capacity") }
    p := &MagicContainer[T]{make([]int, capacity), make([]int, capacity), make([]T, 0, capacity)}
    for i := range p.ids { p.ids[i] = i; p.sparse[i] = i }
    return p
}
func (p *MagicContainer[T]) Len() int { return len(p.data) }
func (p *MagicContainer[T]) Capacity() int { return len(p.ids) }
func (p *MagicContainer[T]) Contains(id int) bool {
    return id >= 0 && id < len(p.sparse) && p.sparse[id] < len(p.data)
}
func (p *MagicContainer[T]) Insert(value T) (int, bool) {
    if len(p.data) == len(p.ids) { return 0, false }
    id := p.ids[len(p.data)]
    p.data = append(p.data, value)
    return id, true
}
func (p *MagicContainer[T]) Get(id int) (T, bool) {
    if !p.Contains(id) { var zero T; return zero, false }
    return p.data[p.sparse[id]], true
}
func (p *MagicContainer[T]) Erase(id int) bool {
    if !p.Contains(id) { return false }
    d, last := p.sparse[id], len(p.data)-1
    moved := p.ids[last]
    p.data[d] = p.data[last]
    p.ids[d], p.ids[last] = moved, id
    p.sparse[moved], p.sparse[id] = d, last
    var zero T
    p.data[last] = zero // Release any references held by an inactive slot.
    p.data = p.data[:last]
    return true
}
// Visit live values without exposing a mutable slice. Do not structurally mutate
// the pool inside fn; values containing references retain their own semantics.
func (p *MagicContainer[T]) ForEach(fn func(int, T)) {
    for d, value := range p.data { fn(p.ids[d], value) }
}
func check(ok bool) { if !ok { panic("smoke test failed") } }
func main() {
    p := NewMagicContainer[int](3)
    a, ok := p.Insert(10); check(ok && a == 0)
    b, ok := p.Insert(20); check(ok && b == 1)
    c, ok := p.Insert(30); check(ok && c == 2)
    _, ok = p.Insert(99); check(!ok)
    check(p.Erase(b) && !p.Contains(b))
    value, ok := p.Get(c); check(ok && value == 30)
    d, ok := p.Insert(40); check(ok && d == b)
    value, ok = p.Get(b); check(ok && value == 40)
    check(!p.Erase(99) && !p.Erase(-1))
    check(p.Erase(c) && p.Len() == 2 && p.data[0] == 10 && p.data[1] == 40)
    zero := NewMagicContainer[int](0)
    _, ok = zero.Insert(1); check(!ok && !zero.Erase(0))
    fmt.Println("PASS: IDs 0,1,2; erase 1; reuse 1; dense [10,40]")
}
