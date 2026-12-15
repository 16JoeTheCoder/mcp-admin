---
name: godot-4-deterministic-systems
description: Architecture rules for Godot 4 games that need reproducible simulation, replays, rollback netcode or reliable tests. Use when structuring gameplay systems in GDScript or C#.
---

# Godot 4: deterministic gameplay systems

A deterministic simulation gives the same result from the same inputs every time. You need it for replays, lockstep or rollback multiplayer, and tests you can trust. Godot does not give it to you by default.

## Separate simulation from presentation

- Put game rules in plain objects or `RefCounted` classes that take state plus input and return the next state. Nodes only read that state to draw, animate and play sound.
- Step the simulation in `_physics_process` at a fixed tick (`Engine.physics_ticks_per_second`, commonly 60). Never use `_process` delta for rules.
- Render with interpolation between the last two ticks so the game looks smooth above the tick rate.

## Remove hidden sources of randomness

- Own one `RandomNumberGenerator` per simulation with an explicit `seed`. Do not call global `randi()` or `randf()` in rules.
- Never iterate a `Dictionary` for logic order when insertion order could differ between peers; sort keys first.
- Avoid `Time.get_ticks_msec()`, frame counts and signal arrival order inside rules. Signals are fine for presentation.
- Physics engines are not deterministic across machines. For gameplay that must match, use your own collision math on integers or fixed-point values, and keep `RigidBody3D` for effects.

## Numbers

- Floats differ across CPUs and compilers. For lockstep across platforms, store positions as integers (for example millimetres or 1/1000 tiles) and convert only for rendering.
- Write your own fixed-point helpers for multiply and divide, and test their rounding.

## Inputs are the only thing you send

- Represent a tick's input as a small struct (buttons as bit flags, axes quantised to a byte).
- Record `(tick, player, input)` to replay a match. If a replay diverges, the simulation leaked nondeterminism.
- For rollback: keep a ring buffer of snapshots, restore on a late input, and re-simulate forward. Snapshots must be cheap, so keep state compact and avoid deep node trees in it.

## Structure

- Autoload one `Simulation` service that owns tick, RNG and state; systems register with it in a fixed order.
- Use resources (`.tres`) for tuning data, loaded once and treated as read-only during a match.
- Avoid `await` inside simulation code. A coroutine resumes on a frame, not a tick.

## Test it

1. Run 10,000 ticks twice with the same seed and inputs; hash the state each tick; hashes must match.
2. Run the same check on a second OS or architecture before claiming cross-platform lockstep.
3. Add a debug overlay that shows the state hash so desyncs are visible in playtests.
