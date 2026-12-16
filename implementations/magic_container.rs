// MIT License. Fixed-capacity Magic Container; no generation counters.
// Removed IDs are immediately reusable. Dense order and positions can change.
// rustc --edition=2021 implementations/magic_container.rs -o /tmp/magic_container_rs
pub struct MagicContainer<T> {
    sparse: Vec<usize>,
    ids: Vec<usize>,
    data: Vec<T>,
}
impl<T> MagicContainer<T> {
    pub fn new(capacity: usize) -> Self {
        Self { sparse: (0..capacity).collect(), ids: (0..capacity).collect(),
               data: Vec::with_capacity(capacity) }
    }
    pub fn len(&self) -> usize { self.data.len() }
    pub fn is_empty(&self) -> bool { self.data.is_empty() }
    pub fn capacity(&self) -> usize { self.ids.len() }
    pub fn contains(&self, id: usize) -> bool {
        id < self.capacity() && self.sparse[id] < self.len()
    }
    // Full returns the uninserted payload to the caller.
    pub fn insert(&mut self, value: T) -> Result<usize, T> {
        if self.len() == self.capacity() { return Err(value); }
        let id = self.ids[self.len()];
        self.data.push(value);
        Ok(id)
    }
    pub fn get(&self, id: usize) -> Option<&T> {
        if self.contains(id) { Some(&self.data[self.sparse[id]]) } else { None }
    }
    pub fn get_mut(&mut self, id: usize) -> Option<&mut T> {
        if self.contains(id) { Some(&mut self.data[self.sparse[id]]) } else { None }
    }
    pub fn erase(&mut self, id: usize) -> bool {
        if !self.contains(id) { return false; }
        let d = self.sparse[id];
        let last = self.len() - 1;
        let moved = self.ids[last];
        // Keep metadata coherent before the removed value's destructor runs.
        self.ids.swap(d, last);
        self.sparse[moved] = d;
        self.sparse[id] = last;
        drop(self.data.swap_remove(d));
        true
    }
    pub fn values(&self) -> &[T] { &self.data }
}
fn main() {
    let mut p = MagicContainer::new(3);
    let a = p.insert(10).unwrap();
    let b = p.insert(20).unwrap();
    let c = p.insert(30).unwrap();
    assert_eq!((a,b,c), (0,1,2));
    assert!(p.insert(99).is_err());
    assert!(p.erase(b) && !p.contains(b));
    assert_eq!(p.get(c), Some(&30));
    assert_eq!(p.insert(40), Ok(b));
    assert_eq!(p.get(b), Some(&40)); // Deliberate raw-ID reuse hazard.
    assert!(!p.erase(99));
    assert!(p.erase(c));
    assert_eq!(p.values(), &[10,40]);
    let mut zero = MagicContainer::new(0);
    assert!(zero.insert(1).is_err() && !zero.erase(0));
    println!("PASS: IDs 0,1,2; erase 1; reuse 1; dense [10,40]");
}
