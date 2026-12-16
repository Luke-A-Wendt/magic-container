/* MIT License. Fixed-capacity adaptation of the video's Magic Container.
 * Payload is int64_t; IDs are stable only while live. Erased IDs are reused,
 * so an old raw ID can alias a new value. Erase changes iteration order.
 * Build demo: cc -std=c11 -Wall -Wextra -Wpedantic -DMAGIC_CONTAINER_DEMO
 *            implementations/magic_container.c -o /tmp/magic_container_c
 */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

typedef struct {
    size_t capacity, size;
    size_t *sparse, *ids;
    int64_t *data; /* Only data[0..size) is live. */
} MagicContainer;

/* Call once on a new object, or after magic_container_destroy. */
bool magic_container_init(MagicContainer *p, size_t capacity) {
    *p = (MagicContainer){0};
    if (capacity > SIZE_MAX / sizeof(size_t) ||
        capacity > SIZE_MAX / sizeof(int64_t)) return false;
    if (!capacity) return true;
    p->sparse = malloc(capacity * sizeof *p->sparse);
    p->ids = malloc(capacity * sizeof *p->ids);
    p->data = malloc(capacity * sizeof *p->data);
    if (!p->sparse || !p->ids || !p->data) {
        free(p->sparse); free(p->ids); free(p->data);
        *p = (MagicContainer){0};
        return false;
    }
    p->capacity = capacity;
    for (size_t i = 0; i < capacity; ++i) p->sparse[i] = p->ids[i] = i;
    return true;
}

void magic_container_destroy(MagicContainer *p) {
    free(p->sparse); free(p->ids); free(p->data);
    *p = (MagicContainer){0};
}

bool magic_container_contains(const MagicContainer *p, size_t id) {
    return id < p->capacity && p->sparse[id] < p->size;
}

/* On failure, leaves p and optional id_out unchanged. */
bool magic_container_insert(MagicContainer *p, int64_t value, size_t *id_out) {
    if (p->size == p->capacity) return false;
    size_t id = p->ids[p->size];
    p->data[p->size++] = value;
    if (id_out) *id_out = id;
    return true;
}

bool magic_container_get(const MagicContainer *p, size_t id, int64_t *value_out) {
    if (!magic_container_contains(p, id)) return false;
    if (value_out) *value_out = p->data[p->sparse[id]];
    return true;
}

bool magic_container_erase(MagicContainer *p, size_t id) {
    if (!magic_container_contains(p, id)) return false;
    size_t d = p->sparse[id], last = p->size - 1;
    size_t moved = p->ids[last];
    p->data[d] = p->data[last];
    p->ids[d] = moved;
    p->ids[last] = id;
    p->sparse[moved] = d;
    p->sparse[id] = last;
    --p->size;
    return true;
}

#ifdef MAGIC_CONTAINER_DEMO
#include <assert.h>
#include <stdio.h>
static void check(const MagicContainer *p) {
    assert(p->size <= p->capacity);
    for (size_t i = 0; i < p->capacity; ++i) {
        assert(p->ids[i] < p->capacity);
        assert(p->sparse[p->ids[i]] == i);
        assert(p->ids[p->sparse[i]] == i);
    }
}
int main(void) {
    MagicContainer p;
    assert(magic_container_init(&p, 3));
    size_t a, b, c, d;
    int64_t value;
    assert(magic_container_insert(&p, 10, &a) && a == 0);
    assert(magic_container_insert(&p, 20, &b) && b == 1);
    assert(magic_container_insert(&p, 30, &c) && c == 2);
    assert(!magic_container_insert(&p, 99, NULL));
    assert(magic_container_erase(&p, b));
    assert(!magic_container_contains(&p, b));
    assert(magic_container_get(&p, c, &value) && value == 30);
    assert(magic_container_insert(&p, 40, &d) && d == b);
    assert(magic_container_get(&p, b, &value) && value == 40);
    assert(!magic_container_erase(&p, 99));
    assert(magic_container_erase(&p, c));
    assert(p.size == 2 && p.data[0] == 10 && p.data[1] == 40);
    check(&p);
    /* Churn, including tail erasure and a full/empty transition. */
    for (size_t k = 0; k < 10000; ++k) {
        while (p.size) { assert(magic_container_erase(&p, p.ids[p.size / 2])); check(&p); }
        for (size_t j = 0; j < p.capacity; ++j) {
            assert(magic_container_insert(&p, (int64_t)j, NULL)); check(&p);
        }
    }
    magic_container_destroy(&p);
    assert(magic_container_init(&p, 0));
    assert(!magic_container_insert(&p, 1, NULL));
    assert(!magic_container_erase(&p, 0));
    assert(!magic_container_contains(&p, SIZE_MAX));
    magic_container_destroy(&p);
    puts("PASS: IDs 0,1,2; erase 1; reuse 1; dense [10,40]");
}
#endif
