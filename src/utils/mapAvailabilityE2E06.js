// A MapLibre load/idle event also fires if *all* raster requests failed.
// Match successful OSM tiles to the current viewport, including cache hits on return.
const key = ({z,x,y}) => `${z}/${x}/${y}`;
export function coversPoint({z,x,y},{lng,lat}) {
  const scale = 2 ** z;
  const dx = Math.floor((lng+180)/360 * scale);
  const dy = Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2 * scale);
  return x === ((dx % scale)+scale)%scale && y === dy;
}

export function observeRaster(map, notify) {
  const loaded = new Map();
  let stopped = false, timer, status = "loading";
  function tiles() {
    return map.coveringTiles({tileSize:256, roundZoom:true, minzoom:0, maxzoom:19})
      .map(t=>t.canonical).filter(t=>loaded.get(key(t))?.state === "loaded");
  }
  function publish(next) {
    if (stopped || next === status) return;
    status = next;
    notify(next);
  }
  function check(final = false) {
    if (stopped || map.isMoving()) return;
    if (tiles().length) {
      clearTimeout(timer);
      publish("ready");
    } else if (final) publish("error");
    else {
      clearTimeout(timer);
      timer = setTimeout(()=>check(true),10000);
    }
  }
  function data(event) {
    if (event.sourceId !== "osm" || !event.tile || event.tile.state !== "loaded") return;
    const id = key(event.tile.tileID.canonical);
    loaded.delete(id);
    loaded.set(id,event.tile);
    if (loaded.size > 512) loaded.delete(loaded.keys().next().value);
    check();
  }
  function error(event) {
    if (event.tile?.tileID) loaded.delete(key(event.tile.tileID.canonical));
    check(!event.tile || map.areTilesLoaded());
  }
  const events = {sourcedata:data, error, idle:()=>check(true), moveend:()=>check(), resize:()=>check()};
  for (const [name,fn] of Object.entries(events)) map.on(name,fn);
  timer = setTimeout(()=>check(true),10000);
  return {
    accepts(point) {
      return !stopped && status === "ready" && !map.isMoving() &&
        tiles().some(tile=>coversPoint(tile,point));
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      for (const [name,fn] of Object.entries(events)) map.off(name,fn);
      loaded.clear();
    }
  };
}
