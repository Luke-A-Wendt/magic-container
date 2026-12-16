# R semantic reference: public IDs and stored indices are ZERO-based.
# In R storage, sparse[ids[i] + 1L] == i - 1L across the full capacity.
# R copy-on-modify can copy vectors during mutation; this port does NOT
# promise native O(1) mutation costs. Use a native backend for hot loops.
# Payloads are in a fixed-size list with a live prefix; NULL is supported.
# Order is unstable and deleted IDs are recyclable (no generation safety).
MagicContainer <- function(capacity) {
  valid_integer <- function(x) {
    is.numeric(x) && !is.complex(x) && length(x) == 1L && !is.na(x) &&
      is.finite(x) && x == floor(x)
  }
  if (!valid_integer(capacity) || capacity < 0 || capacity > .Machine$integer.max) {
    stop("capacity must be an integer in [0, .Machine$integer.max]")
  }
  cap <- as.integer(capacity)
  ids <- seq_len(cap) - 1L
  sparse <- ids
  data <- vector("list", cap)
  n <- 0L

  contains <- function(id) {
    valid_integer(id) && id >= 0 && id < cap && sparse[id + 1L] < n
  }
  insert <- function(value) {
    if (n == cap) stop("pool is full")
    id <- ids[n + 1L]
    data[n + 1L] <<- list(value)
    n <<- n + 1L
    id
  }
  get <- function(id) {
    if (!contains(id)) stop("ID is not live")
    data[[sparse[id + 1L] + 1L]]
  }
  erase <- function(id) {
    if (!contains(id)) return(FALSE)
    dense <- sparse[id + 1L]
    last <- n - 1L
    moved <- ids[last + 1L]
    if (dense != last) data[dense + 1L] <<- data[last + 1L]
    ids[dense + 1L] <<- moved
    ids[last + 1L] <<- id
    sparse[moved + 1L] <<- dense
    sparse[id + 1L] <<- last
    data[last + 1L] <<- list(NULL)
    n <<- last
    TRUE
  }
  list(capacity = function() cap, size = function() n, contains = contains,
       insert = insert, get = get, erase = erase,
       values = function() data[seq_len(n)])
}

if (sys.nframe() == 0L) {
  p <- MagicContainer(3)
  a <- p$insert("A"); b <- p$insert("B"); c <- p$insert("C")
  stopifnot(identical(c(a, b, c), 0:2))
  stopifnot(p$erase(b), identical(p$values(), list("A", "C")))
  stopifnot(p$get(c) == "C", !p$contains(b))
  stopifnot(p$insert("D") == b, identical(p$values(), list("A", "C", "D")))
  stopifnot(p$erase(c), identical(p$values(), list("A", "D")))
  stopifnot(!p$erase(c), !p$erase(-1))
  failed <- tryCatch({ MagicContainer(0)$insert("X"); FALSE }, error = function(e) TRUE)
  stopifnot(failed)
  cat("R MagicContainer smoke test passed\n")
}
