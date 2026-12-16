-- MIT License. GHC/base/array. Mutable IOArray version; not a persistent structure.
-- Fixed capacity, boxed generic payloads, raw-ID reuse, unstable dense order.
-- ghc -O2 -main-is MagicContainer.main implementations/MagicContainer.hs -o /tmp/pool_hs
module MagicContainer
  (MagicContainer, newPool, size, capacity, contains, insert, get, erase, values, main)
where

import Control.Monad (forM, unless)
import Data.Array.IO (IOArray, IOUArray, newArray, newListArray, readArray, writeArray)
import Data.IORef (IORef, newIORef, readIORef, writeIORef)

data MagicContainer a = MagicContainer
  { capacity :: !Int
  , liveCount :: !(IORef Int)
  , sparse :: !(IOUArray Int Int)
  , ids :: !(IOUArray Int Int)
  , payloads :: !(IOArray Int (Maybe a))
  }

newPool :: Int -> IO (MagicContainer a)
newPool cap
  | cap < 0 = ioError (userError "negative capacity")
  | otherwise = do
      n <- newIORef 0
      sp <- newListArray (0, cap - 1) [0 .. cap - 1]
      ds <- newListArray (0, cap - 1) [0 .. cap - 1]
      vs <- newArray (0, cap - 1) Nothing
      pure (MagicContainer cap n sp ds vs)

size :: MagicContainer a -> IO Int
size = readIORef . liveCount

contains :: MagicContainer a -> Int -> IO Bool
contains p ident
  | ident < 0 || ident >= capacity p = pure False
  | otherwise = do
      d <- readArray (sparse p) ident
      n <- size p
      pure (d < n)

insert :: MagicContainer a -> a -> IO (Maybe Int)
insert p value = do
  n <- size p
  if n == capacity p then pure Nothing else do
    ident <- readArray (ids p) n
    writeArray (payloads p) n (Just value)
    writeIORef (liveCount p) (n + 1)
    pure (Just ident)

get :: MagicContainer a -> Int -> IO (Maybe a)
get p ident = do
  present <- contains p ident
  if not present then pure Nothing else do
    d <- readArray (sparse p) ident
    readArray (payloads p) d

erase :: MagicContainer a -> Int -> IO Bool
erase p ident = do
  present <- contains p ident
  if not present then pure False else do
    d <- readArray (sparse p) ident
    n <- size p
    let lastIndex = n - 1
    moved <- readArray (ids p) lastIndex
    tailValue <- readArray (payloads p) lastIndex
    writeArray (payloads p) d tailValue
    writeArray (ids p) d moved
    writeArray (ids p) lastIndex ident
    writeArray (sparse p) moved d
    writeArray (sparse p) ident lastIndex
    writeArray (payloads p) lastIndex Nothing
    writeIORef (liveCount p) lastIndex
    pure True

-- O(n) snapshot. The IO discipline makes updates explicit but is not a lock.
-- Concurrent use/asynchronous exceptions require external synchronization.
values :: MagicContainer a -> IO [a]
values p = do
  n <- size p
  forM [0 .. n - 1] $ \d -> do
    value <- readArray (payloads p) d
    case value of
      Just x -> pure x
      Nothing -> ioError (userError "broken dense-prefix invariant")

check :: Bool -> IO ()
check ok = unless ok (ioError (userError "smoke test failed"))

main :: IO ()
main = do
  p <- newPool 3 :: IO (MagicContainer Int)
  a <- insert p 10
  b <- insert p 20
  c <- insert p 30
  full <- insert p 99
  check (a == Just 0 && b == Just 1 && c == Just 2 && full == Nothing)
  removed <- erase p 1
  absent <- contains p 1
  survivor <- get p 2
  check (removed && not absent && survivor == Just 30)
  reused <- insert p 40
  replacement <- get p 1
  check (reused == Just 1 && replacement == Just 40)
  invalid <- erase p 99
  negative <- erase p (-1)
  removedTail <- erase p 2
  dense <- values p
  check (not invalid && not negative && removedTail && dense == [10,40])
  zero <- newPool 0 :: IO (MagicContainer Int)
  zeroInsert <- insert zero 1
  zeroErase <- erase zero 0
  check (zeroInsert == Nothing && not zeroErase)
  putStrLn "PASS: IDs 0,1,2; erase 1; reuse 1; dense [10,40]"
