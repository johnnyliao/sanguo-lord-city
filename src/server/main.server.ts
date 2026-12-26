// Server entry. profileService.server.ts (save) and outfitShop.server.ts (Game Pass grants) are scripts of their own and
// start by themselves; outfitService and the field combat are modules, so they are loaded here.
import "./lordStats";
import "./outfitService";
import "./fieldCombatService";
import "./worldMap";
import "./plotService";
import "./displayService";
import "./gateService";
import "./tutorial";
import "./wildGenerals";
import "./worldEvents";
import "./teleportService";
import "./armoryService";
import "./dailyService";

print("[lord-city] server ready");
