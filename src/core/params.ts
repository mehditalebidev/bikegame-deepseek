/**
 * DUSTLINE MX — central tuning file.
 *
 * Everything that decides how the game *feels* lives here. Units are SI:
 * metres, kilograms, seconds, newtons, radians. One metre is `VIEW.pixelsPerMetre`
 * pixels on screen at zoom 1.
 *
 * Handy reference for the bike geometry (all in chassis-local metres, +x forward, +y up):
 *
 *      rider head (crash sensor)
 *           o
 *          /|\        <- rider torso fixture
 *      ____/_|_\____  <- frame hull fixture
 *     |             |
 *     O-------------O   <- wheel centres, joined to the chassis by WheelJoints
 *     rear         front
 */

export const VIEW = {
  /** How many metres of world are visible vertically at zoom 1. */
  metresTall: 15.5,
  /** Vertical camera offset (metres) so the bike sits slightly below centre. */
  cameraBias: 0.55,
};

export const WORLD = {
  /** Gravity magnitude (m/s^2). Box2D style: 10 reads as "video-game earth". */
  gravity: 10,
  /** Fixed physics timestep. 120 Hz keeps wheels from tunnelling at top speed. */
  fixedDt: 1 / 120,
  velocityIterations: 8,
  positionIterations: 3,
  /** Max physics steps simulated per rendered frame before we give up catching up. */
  maxStepsPerFrame: 10,
  /** Below this y the rider is considered lost in a pit. Levels set their own. */
  killY: -60,
  /** Contact categories (bit masks). */
  category: {
    terrain: 0x0001,
    bike: 0x0002,
    prop: 0x0004,
    pickup: 0x0008,
    ragdoll: 0x0010,
  },
};

/** Collision filtering: what each category is allowed to touch. */
export const MASK = {
  terrain: 0xffff,
  /** The bike must also see sensors (pickups, checkpoints, finish). */
  bike: WORLD.category.terrain | WORLD.category.prop | WORLD.category.pickup,
  prop: 0xffff,
  pickup: WORLD.category.bike | WORLD.category.ragdoll,
  ragdoll: 0xffff,
};

/** Bike fixtures carry one of these so crash code can identify what got hit. */
export const PART = {
  frame: 'frame',
  rider: 'rider',
  head: 'head',
  wheel: 'wheel',
} as const;

export interface BikePreset {
  id: string;
  name: string;
  blurb: string;
  /** Paint colours used by the renderer. */
  paint: { frame: number; accent: number; rim: number; rider: number };
  /** Wheel circle radius (m) and density (kg/m^2). */
  wheelRadius: number;
  wheelDensity: number;
  /** Chassis + rider body density (kg/m^2). */
  bodyDensity: number;
  /** Peak drive torque at the rear axle (N*m). More = harder acceleration & wheelies. */
  engineTorque: number;
  /** Wheel angular speed the motor aims for (rad/s). x wheelRadius = top speed. */
  maxWheelSpeed: number;
  /** Extra torque the motor can supply for reverse (N*m). */
  reverseTorque: number;
  /** Brake torque per axle at full input (N*m). Front brake pitches the bike forward. */
  brakeTorqueRear: number;
  brakeTorqueFront: number;
  /** Suspension spring frequency (Hz) and damping ratio (1 = critically damped). */
  suspensionHz: number;
  suspensionDamping: number;
  /** Suspension travel used by the renderer for visual compression (m). */
  suspensionTravel: number;
  /** Airborne rotation: target rate (rad/s) and the torque ceiling to reach it (N*m). */
  airRate: number;
  airTorque: number;
  /** Ground weight-shift: target pitch rate (rad/s) and torque ceiling (N*m). */
  groundRate: number;
  groundLeanTorque: number;
  /** Tyre friction coefficients. Rear drives, front steers. */
  rearFriction: number;
  frontFriction: number;
  /** Angular damping applied to the wheels (air drag on the rotating mass). */
  wheelAngularDamping: number;
  /** Angular damping of the chassis in the air (keeps flips from running away). */
  airAngularDamping: number;
  /** Fuel tank size (seconds of idle burn x economy below). */
  fuelEconomy: number;
  nameplate: string;
}

/**
 * The three rideable machines. Differences are deliberately noticeable:
 * Wisp turns and flips fast but spins its wheel, Mule is planted but heavy.
 */
export const BIKE_PRESETS: BikePreset[] = [
  {
    id: 'trailfox',
    name: 'Trailfox 250',
    nameplate: 'TRAILFOX',
    blurb: 'The all-rounder. Predictable power, friendly suspension.',
    paint: { frame: 0xe4562a, accent: 0xf7c14a, rim: 0xd8d4cc, rider: 0x2c3550 },
    wheelRadius: 0.32,
    wheelDensity: 42,
    bodyDensity: 128,
    engineTorque: 300,
    maxWheelSpeed: 47,
    reverseTorque: 110,
    brakeTorqueRear: 330,
    brakeTorqueFront: 300,
    suspensionHz: 5.0,
    suspensionDamping: 0.82,
    suspensionTravel: 0.17,
    airRate: 4.6,
    airTorque: 470,
    groundRate: 2.1,
    groundLeanTorque: 380,
    rearFriction: 1.45,
    frontFriction: 1.05,
    wheelAngularDamping: 0.35,
    airAngularDamping: 0.55,
    fuelEconomy: 1.0,
  },
  {
    id: 'wisp',
    name: 'Wisp 125',
    nameplate: 'WISP',
    blurb: 'Featherweight two-stroke. Flicks and flips like a toy, wheelspins with ease.',
    paint: { frame: 0x37b2d4, accent: 0xeaf6ff, rim: 0xc9d6dd, rider: 0x1f2740 },
    wheelRadius: 0.29,
    wheelDensity: 34,
    bodyDensity: 100,
    engineTorque: 240,
    maxWheelSpeed: 50,
    reverseTorque: 95,
    brakeTorqueRear: 250,
    brakeTorqueFront: 235,
    suspensionHz: 5.6,
    suspensionDamping: 0.74,
    suspensionTravel: 0.19,
    airRate: 5.4,
    airTorque: 380,
    groundRate: 2.5,
    groundLeanTorque: 330,
    rearFriction: 1.3,
    frontFriction: 0.95,
    wheelAngularDamping: 0.3,
    airAngularDamping: 0.45,
    fuelEconomy: 1.0,
  },
  {
    id: 'mule',
    name: 'Iron Mule 450',
    nameplate: 'MULE',
    blurb: 'Heavy four-stroke enduro. Slow to turn, impossible to upset.',
    paint: { frame: 0x6d8a3c, accent: 0x2f3a22, rim: 0xbdb49c, rider: 0x3a2f26 },
    wheelRadius: 0.34,
    wheelDensity: 50,
    bodyDensity: 150,
    engineTorque: 380,
    maxWheelSpeed: 43,
    reverseTorque: 140,
    brakeTorqueRear: 390,
    brakeTorqueFront: 350,
    suspensionHz: 4.4,
    suspensionDamping: 0.9,
    suspensionTravel: 0.15,
    airRate: 3.9,
    airTorque: 640,
    groundRate: 1.9,
    groundLeanTorque: 820,
    rearFriction: 1.6,
    frontFriction: 1.1,
    wheelAngularDamping: 0.4,
    airAngularDamping: 0.7,
    fuelEconomy: 1.15,
  },
];

export function getPreset(id: string): BikePreset {
  return BIKE_PRESETS.find((p) => p.id === id) ?? BIKE_PRESETS[0];
}

/** Fuel system constants. Burn is in units/second, tank is 0..100. */
export const FUEL = {
  tank: 100,
  /** Burn while the engine idles. */
  idleBurn: 0.45,
  /** Additional burn at full throttle. */
  throttleBurn: 1.25,
  /** Extra burn while the engine is loaded up (wheelspin / climbing under power). */
  loadBurn: 0.6,
  /** Units restored by one canister. */
  pickupValue: 26,
  /** Respawn fuel after a crash at a checkpoint: never below this fraction. */
  respawnFraction: 0.45,
  /** Seconds between fuel hitting zero and the stage failing (funeral march). */
  stallGrace: 2.6,
};

export const CRASH = {
  /** Closing speed (m/s) into a frame/rider impact that ends the run. */
  impactSpeed: 7.2,
  /** Closing speed (m/s) that makes a head touch fatal. */
  headSpeed: 0.9,
  /** Hard landing: wheel closing speed above this may be fatal if the angle is bad. */
  landingSpeed: 9.5,
  /** Cosine of the allowed chassis tilt (vs contact normal) on a hard landing. */
  landingCos: 0.45,
  /** Seconds spent inverted while touching the ground before it's a crash. */
  rolloverTime: 0.45,
  /** Grace period after respawn where nothing can kill you (seconds). */
  spawnGrace: 0.7,
  /** Seconds of ragdoll before the restart prompt appears. */
  ragdollTime: 1.6,
};

export const CAMERA = {
  /** Look-ahead distance = velocity.x * this, clamped to `lookAheadMax`. */
  lookAheadFactor: 0.42,
  lookAheadMax: 7.5,
  /** Position spring stiffness / damping for the follow. */
  stiffness: 9.0,
  damping: 1.5,
  /** Vertical velocity feed-forward so big drops stay in frame. */
  verticalLead: 0.18,
  /** Zoom-out per m/s of speed. */
  speedZoom: 0.006,
  minZoom: 0.72,
  maxZoom: 1.12,
};

/** Scoring thresholds used for the star rating. */
export const SCORE = {
  /** Fraction of the level's target time that still earns the time star. */
  timeStarSlack: 1.0,
  crashPenaltyStars: 1,
  /** Fuel collected above this fraction keeps the efficiency star. */
  fuelStarFraction: 0.35,
};
