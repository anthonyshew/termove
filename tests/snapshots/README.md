# Visual Snapshots

This directory contains visual snapshots of animation frames for testing.

Each snapshot captures:
- The rendered frame at a specific animation progress point
- Both the raw ANSI output and a stripped/readable version
- Token positions and fade values for debugging

## Snapshot Format

Snapshots are stored as `.txt` files with:
1. A header showing animation progress and metadata
2. The visual frame (ANSI stripped for readability)
3. Token state details (positions, fades)

## Updating Snapshots

Run `bun test --update-snapshots` to regenerate snapshots when animation logic changes intentionally.
