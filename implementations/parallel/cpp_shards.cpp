// C++20: runnable owner-sharded example. Each jthread owns one container.
// g++ -std=c++20 -O2 -pthread implementations/parallel/cpp_shards.cpp -o /tmp/magic-shards
#include "../magic_container.hpp"
#include <thread>
#include <memory>
#include <algorithm>
#include <iostream>
#include <cassert>
struct Particle { double x=0, velocity=1; };
int main() {
    const auto workers=std::clamp(std::thread::hardware_concurrency(),1u,8u);
    std::vector<std::unique_ptr<MagicContainer<Particle>>> shards;
    for (unsigned i=0;i<workers;++i) shards.emplace_back(std::make_unique<MagicContainer<Particle>>(4096));
    {
        std::vector<std::jthread> threads;
        for (unsigned owner=0;owner<workers;++owner) threads.emplace_back([&,owner] {
            auto& pool=*shards[owner];
            for (int i=0;i<3000;++i) { auto id=pool.insert(Particle{double(i),1}); assert(id); }
            for (int epoch=0;epoch<12;++epoch) {
                for (std::size_t d=0;d<pool.size();++d) pool.get(pool.id_at(d))->x+=1.0/30;
                auto dead=pool.id_at(pool.size()/2);assert(pool.erase(dead));
                auto born=pool.insert(Particle{});assert(born);assert(pool.invariant());
            }
        });
    } // jthread destruction joins; results can now be observed safely.
    std::size_t live=0;for (const auto& s:shards) live+=s->size();
    assert(live==workers*3000);std::cout<<"PASS "<<workers<<" owners, "<<live<<" live values\n";
}
