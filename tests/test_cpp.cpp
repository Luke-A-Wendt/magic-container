#include "../implementations/magic_container.hpp"
#include <cassert>
#include <map>
#include <random>
#include <iostream>
int main(){MagicContainer<int> p(1000);std::map<std::size_t,int> reference;std::mt19937 rng(42);for(int k=0;k<50000;k++){if((rng()%2||reference.empty())&&reference.size()<1000){auto id=p.insert(k);assert(id);reference[*id]=k;}else if(!reference.empty()){auto it=reference.begin();std::advance(it,rng()%reference.size());assert(p.erase(it->first));reference.erase(it);}assert(p.invariant());assert(p.size()==reference.size());for(auto [id,v]:reference)assert(p.get(id)&&*p.get(id)==v);}std::cout<<"PASS 50,000 differential operations\n";}
