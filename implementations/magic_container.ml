(* OCaml: fixed capacity; dense live prefix; 0-based recyclable integer IDs.
   Invariant: sparse.(ids.(i)) = i for the FULL capacity.
   Payload references occupy an option array, preallocated at creation.
   Erasure swaps the last value into the hole, so order is not stable.
   An erased ID may be reused: no generation protection against stale IDs. *)
type 'a magic_container = {
  capacity : int;
  ids : int array;
  sparse : int array;
  data : 'a option array;
  mutable size : int;
}

let create capacity =
  if capacity < 0 then invalid_arg "negative capacity";
  { capacity; ids = Array.init capacity Fun.id;
    sparse = Array.init capacity Fun.id;
    data = Array.make capacity None; size = 0 }

let contains p id =
  id >= 0 && id < p.capacity && p.sparse.(id) < p.size

let insert p value =
  if p.size = p.capacity then invalid_arg "pool is full";
  let id = p.ids.(p.size) in
  p.data.(p.size) <- Some value;
  p.size <- p.size + 1;
  id

let get p id =
  if not (contains p id) then raise Not_found;
  match p.data.(p.sparse.(id)) with
  | Some value -> value
  | None -> failwith "broken live-prefix invariant"

let erase p id =
  if not (contains p id) then false
  else begin
    let dense = p.sparse.(id) in
    let last = p.size - 1 in
    let moved = p.ids.(last) in
    if dense <> last then p.data.(dense) <- p.data.(last);
    p.ids.(dense) <- moved;
    p.ids.(last) <- id;
    p.sparse.(moved) <- dense;
    p.sparse.(id) <- last;
    p.data.(last) <- None;
    p.size <- last;
    true
  end

let iter f p =
  (* Do not structurally mutate p while iterating. *)
  for i = 0 to p.size - 1 do
    match p.data.(i) with Some value -> f value | None -> assert false
  done

let values p =
  let rec copy i acc =
    if i < 0 then acc
    else match p.data.(i) with
      | Some value -> copy (i - 1) (value :: acc)
      | None -> failwith "broken live-prefix invariant"
  in copy (p.size - 1) [] (* O(n) snapshot. *)

let smoke_test () =
  let p = create 3 in
  let a = insert p "A" in
  let b = insert p "B" in
  let c = insert p "C" in
  assert ((a, b, c) = (0, 1, 2));
  assert (erase p b && values p = ["A"; "C"]);
  assert (get p c = "C" && not (contains p b));
  assert (insert p "D" = b && values p = ["A"; "C"; "D"]);
  assert (erase p c && values p = ["A"; "D"]);
  assert (not (erase p c) && not (erase p (-1)));
  let full = try ignore (insert (create 0) "X"); false
    with Invalid_argument _ -> true in
  assert full;
  print_endline "OCaml MagicContainer smoke test passed"

let () =
  if Array.length Sys.argv > 1 && Sys.argv.(1) = "--test" then smoke_test ()
