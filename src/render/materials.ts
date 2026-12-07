// Material ids shared by terrain, props and buildings. Each art pack decides how a material looks.

export enum M {
  None = 0,
  // terrain tops
  Grass, TallGrass, Flowers, Dirt, Paved, Sand, Shallow, Water, Bridge, Stairs,
  // terrain faces
  Cliff, Bank, BridgeSide,
  // nature
  Leaves, LeavesPine, LeavesAutumn, Bark, Berry, BerryBare, Rock, Ruin, RuinMoss,
  // building
  StoneBrick, StoneBlock, StoneDark, Cobble, PlasterWhite, PlasterCream, Timber, Plank, Log, Thatch,
  RoofRed, RoofBlue, RoofSlate, RoofGreen, RoofOrange, Glass, GlassLit, DoorWood, DoorGlass, Metal, Gold,
  ClothRed, ClothBlue, ClothWhite, ClothPurple, Fire, Crystal, Sod, Hay, Crate, Sack, Field, FieldLine,
  PokeBall, SignP, SignM, Lamp, Scaffold, Ash, WaterPool, Unown, Rope,
  // rustic buildings and shrines: wooden shingle roof, tent canvas, teal temple stone, white marble
  Shingle, Canvas, TempleStone, Marble,
  // natural rock cliff faces (cut stone walls, M.Cliff, stay for ruins)
  RockCliff,
}

/** Build-time sun direction (toward the sun): from the screen's left, a little behind, high up. */
export const SUN: [number, number, number] = (() => {
  const v = [-0.62, 0.34, 1.0];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l] as [number, number, number];
})();
