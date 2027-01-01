/* ANTIDOTE view: CameraRig. Places the THREE camera for the active player:
   Field first person at the eye, Field third person orbiting a pivot behind the player (pulled in
   when solids are in the way), Map top-down, Defense elevated. Reads state only. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var FOV = { first: 70, third: 60, map: 60, defense: 60 };
  var AIM_ZOOM = 0.72;
  // Terrain vertices lie on a 12 m grid and spawns sit exactly on it; a vertex on the camera plane
  // (clip w == 0) rasterises as black garbage on SwiftShader, so the camera never sits on exact values.
  var NUDGE = 1e-3;

  // opts.ground(x, z) -> terrain height; opts.solidsNear(x, z) -> collision solids for the pull-in.
  function create(camera, opts) {
    var mv = A.dataApi.balance().movement;
    var dist = mv.thirdPersonBack;
    var kind = '';
    camera.rotation.order = 'YXZ';

    function setKind(k) {
      if (k === kind) return;
      kind = k;
      camera.fov = FOV[k];
      camera.updateProjectionMatrix();
      if (k === 'third') dist = mv.thirdPersonBack * 1.9;
    }

    function firstPerson(p) {
      var eye = p.stance === 'crouch' ? mv.crouchEyeHeight : mv.eyeHeight;
      camera.position.set(p.x + NUDGE, p.y + eye, p.z + NUDGE);
      camera.rotation.set(p.pitch, p.yaw, 0);
    }

    function thirdPerson(p, dt) {
      var cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
      var fx = -Math.sin(p.yaw) * cp, fy = sp, fz = -Math.cos(p.yaw) * cp;
      var py = p.y + mv.thirdPersonHeight - 0.2 - (p.stance === 'crouch' ? 0.45 : 0);
      // Over the right shoulder, held inside any solid beside the player.
      var rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
      var side = A.world.collision.raycast(opts.solidsNear(p.x, p.z), p.x, p.z, rx, rz, mv.thirdPersonShoulder * 1.5, py - 1.6, py + 1.0, 0.2);
      var px = p.x + rx * side, pz = p.z + rz * side;
      // Visual pull-back so the chunky head and torso read. Collision pull-in still uses the same solids.
      var want = mv.thirdPersonBack * 1.9;
      var horiz = want * cp;
      var target = want;
      if (horiz > 0.05) {
        var free = A.world.collision.raycast(opts.solidsNear(px, pz), px, pz, -fx, -fz, horiz, py - 1.6, py + 1.0, 0.2);
        target = want * free / horiz;
      }
      target = Math.max(0.6, target);
      // Snap in when something blocks, ease back out when it clears.
      dist = target < dist ? target : dist + (target - dist) * Math.min(1, dt * 4);
      var cx = px - fx * dist, cy = py - fy * dist, cz = pz - fz * dist;
      var floor = opts.ground(cx, cz) + 0.3;
      camera.position.set(cx + NUDGE, Math.max(cy, floor), cz + NUDGE);
      camera.rotation.set(p.pitch, p.yaw, 0);
    }

    // p = engine player from the snapshot; mapCam = {x, z, height} from vm.map;
    // defCam = {x, z, height} from vm.defense (iso pan/zoom).
    // Returns the camera kind used.
    function update(p, dt, mapCam, defCam) {
      if (p.mode === 'map') {
        setKind('map');
        var mx = mapCam ? mapCam.x : p.x, mz = mapCam ? mapCam.z : p.z;
        camera.position.set(mx + NUDGE, p.y + (mapCam ? mapCam.height : 150), mz + 0.01);
        camera.lookAt(mx + NUDGE, p.y, mz);
      } else if (p.mode === 'defense') {
        setKind('defense');
        var dx = defCam ? defCam.x : p.x, dz = defCam ? defCam.z : p.z;
        var h = defCam ? defCam.height : 70;
        var pull = h * 0.85;
        camera.position.set(dx + pull + NUDGE, p.y + h, dz + pull + NUDGE);
        camera.lookAt(dx + NUDGE, p.y, dz);
      } else if (p.view === 'third') {
        setKind('third');
        thirdPerson(p, dt);
      } else {
        setKind('first');
        firstPerson(p);
      }
      var fov = FOV[kind] * (p.aim && (kind === 'first' || kind === 'third') ? AIM_ZOOM : 1);
      if (Math.abs(camera.fov - fov) > 0.05) {
        camera.fov += (fov - camera.fov) * Math.min(1, dt * 12);
        camera.updateProjectionMatrix();
      }
      return kind;
    }

    return { update: update, kind: function () { return kind; } };
  }

  A.view = A.view || {};
  A.view.cameraRig = { create: create };
})(globalThis);
