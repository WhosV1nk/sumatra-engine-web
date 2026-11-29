# Component mapping (vehicle_config_v1)

Single source: `backend/app/data/vehicle_config_v1.json`. The frontend gets this mapping from
`GET /api/v1/vehicles/{id}/components` and resolves 3D node → component at runtime. Nothing in the
frontend hardcodes component IDs.

## Coordinate system

+X forward, +Y up, +Z vehicle right. Units are metres. Origin is on the ground under the vehicle centre.
A GLB exported from Blender must use the same axes (Blender: export with "+Y Up").

## Mapping

| Component ID | Name | 3D node | Weight |
|---|---|---|---|
| `body.front_bumper` | Front Bumper | `front_bumper` | 0.04 |
| `body.rear_bumper` | Rear Bumper | `rear_bumper` | 0.04 |
| `body.hood` | Hood | `hood` | 0.03 |
| `body.roof` | Roof | `roof` | 0.03 |
| `wheel.front_left` | Front Left Wheel | `front_left_wheel` | 0.05 |
| `wheel.front_right` | Front Right Wheel | `front_right_wheel` | 0.05 |
| `wheel.rear_left` | Rear Left Wheel | `rear_left_wheel` | 0.05 |
| `wheel.rear_right` | Rear Right Wheel | `rear_right_wheel` | 0.05 |
| `powertrain.engine` | Engine | `engine` | 0.14 |
| `electrical.battery` | Battery | `battery` | 0.10 |
| `braking.system` | Brake System | `brake_system` | 0.12 |
| `suspension.system` | Suspension | `suspension_system` | 0.10 |
| `steering.system` | Steering | `steering_system` | 0.08 |
| `cabin` | Cabin | `cabin` | 0.04 |
| `structure.chassis` | Chassis | `chassis` | 0.08 |

Weights sum to 1.0 (a unit test enforces this). `body_shell` (doors, side panels) is unmapped geometry. It
blocks clicks but you can't select it.

Additions to the PRD §5.2 table: `body.roof` (it is in the §10.2 naming tree) and `electrical.battery` →
node `battery` (in the §5.2 table, missing from the §10.2 tree).

## Node hierarchy (PRD §10.2)

```
vehicle_root
├── body        body_shell, front_bumper, rear_bumper, hood, roof
├── wheels      front_left_wheel, front_right_wheel, rear_left_wheel, rear_right_wheel
├── powertrain  engine
├── electrical  battery
├── braking     brake_system      (4 discs + calipers + master cylinder)
├── suspension  suspension_system (4 struts + coils + control arms)
├── steering    steering_system   (rack, column, wheel)
├── cabin                         (glass + seats)
└── structure   chassis
```

## Swapping in a real GLB

1. Model in Blender, using an object (or empty) named after each 3D node above. Children inherit the mapping.
2. Export GLB with Draco compression and place it in `frontend/public/models/`.
3. Replace `VehicleModel.tsx` with a `useGLTF` loader that wraps each named node in `<Part node=…>`.
   `Part`/`PartMaterial` already handle selection, hover, overlays and x-ray. Clone materials per Part so
   overlays stay reversible.
4. Exterior nodes (body, bumpers, hood, roof, cabin) need `exterior` so x-ray ghosts them.
