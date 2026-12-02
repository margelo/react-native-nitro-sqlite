# Shared Drizzle driver source

This directory owns the Drizzle implementation for both SQLite packages. The
React Native and NitroUI companion packages materialize these files into
`src` before checking or packing, replacing only the SQLite package import.
Edit the implementation here. Each published package includes its own complete
source and does not import this directory at runtime.

The upstream React Native tests live in
`../integrations/react-native/drizzle/src/__tests__`.
