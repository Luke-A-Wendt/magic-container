// MIT License. C++17. Fixed-capacity adaptation of the video's Magic Container.
// IDs survive other erasures, but erased IDs are reused: no generation safety.
// Erase moves the last payload and changes order. References are not stable.
#pragma once
#include <cstddef>
#include <numeric>
#include <optional>
#include <stdexcept>
#include <type_traits>
#include <utility>
#include <vector>

template<class T>
class MagicContainer {
    // A throwing relocation could corrupt the identity/payload relationship.
    static_assert(std::is_nothrow_move_assignable_v<T>,
                  "MagicContainer erase requires nothrow move assignment");
    static_assert(std::is_nothrow_destructible_v<T>,
                  "MagicContainer erase requires nothrow destruction");
    std::vector<std::size_t> sparse_, ids_;
    std::vector<T> data_;
public:
    using id_type = std::size_t;
    explicit MagicContainer(std::size_t capacity) : sparse_(capacity), ids_(capacity) {
        std::iota(sparse_.begin(), sparse_.end(), std::size_t{0});
        std::iota(ids_.begin(), ids_.end(), std::size_t{0});
        data_.reserve(capacity);
    }
    // Own the reserved buffers. Copying requires an explicit policy for IDs and
    // preserving spare payload capacity; this small reference port disables it.
    MagicContainer(const MagicContainer&) = delete;
    MagicContainer& operator=(const MagicContainer&) = delete;
    MagicContainer(MagicContainer&&) noexcept = default;
    MagicContainer& operator=(MagicContainer&&) noexcept = default;
    std::size_t size() const noexcept { return data_.size(); }
    std::size_t capacity() const noexcept { return ids_.size(); }
    bool contains(id_type id) const noexcept {
        return id < capacity() && sparse_[id] < size();
    }
    std::optional<id_type> insert(T value) {
        if (size() == capacity()) return std::nullopt;
        const auto id = ids_[size()];
        // No maps change until construction succeeds. Capacity is pre-reserved.
        data_.push_back(std::move(value));
        return id;
    }
    T* get(id_type id) noexcept {
        return contains(id) ? &data_[sparse_[id]] : nullptr;
    }
    const T* get(id_type id) const noexcept {
        return contains(id) ? &data_[sparse_[id]] : nullptr;
    }
    bool erase(id_type id) noexcept {
        if (!contains(id)) return false;
        const auto d = sparse_[id], last = size() - 1, moved = ids_[last];
        if (d != last) data_[d] = std::move(data_[last]);
        ids_[d] = moved;
        ids_[last] = id;
        sparse_[moved] = d;
        sparse_[id] = last;
        data_.pop_back();
        return true;
    }
    // Read-only dense iteration, O(n). Invalidate iterators on structural edits.
    const std::vector<T>& values() const noexcept { return data_; }
    id_type id_at(std::size_t dense_index) const {
        if (dense_index >= size()) throw std::out_of_range("inactive dense index");
        return ids_[dense_index];
    }
    bool invariant() const noexcept {
        if (size() > capacity()) return false;
        for (std::size_t i = 0; i < capacity(); ++i)
            if (ids_[i] >= capacity() || sparse_[ids_[i]] != i) return false;
        return true;
    }
};
