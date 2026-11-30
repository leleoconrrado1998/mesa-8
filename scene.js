import * as THREE from 'three';
import { BALL_RADIUS, HEAD_STRING, POCKETS, TABLE } from './physics.js';

const SURFACE_Y = 0.80;
const CUE_TIP_RADIUS = .006;
const BALL_COLORS = [
  '#fff6df', '#f6ba2c', '#2358aa', '#c5392d', '#6e3d93', '#e7772d',
  '#328153', '#8e382f', '#191a1b',
];

function makeTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function randomGenerator(seed) {
  return () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function material(color, roughness = .6, metalness = 0, map = null) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, map });
}

function grainTexture() {
  return makeTexture(256, 512, (ctx, width, height) => {
    const random = randomGenerator(9);
    ctx.fillStyle = '#d8c1ab';
    ctx.fillRect(0, 0, width, height);
    for (let x = 0; x < width * 2; x++) {
      const start = random() * width;
      const curve = 1.2 + random() * 4;
      ctx.strokeStyle = random() > .28
        ? `rgba(65,24,13,${.025 + random() * .13})`
        : `rgba(255,231,192,${.065 + random() * .16})`;
      ctx.lineWidth = .35 + random() * 2;
      ctx.beginPath();
      ctx.moveTo(start, 0);
      ctx.bezierCurveTo(start - curve, 175, start + curve, 350, start, height);
      ctx.stroke();
    }
  });
}

function floorTexture() {
  const texture = makeTexture(512, 768, (ctx, width, height) => {
    const random = randomGenerator(32);
    const plank = width / 8;
    for (let column = 0; column < 8; column++) {
      const offset = Math.floor(random() * 250);
      for (let y = offset - 256; y < height; y += 256) {
        const x = column * plank;
        const tint = 64 + Math.floor(random() * 23);
        ctx.fillStyle = `rgb(${tint},${Math.round(tint * .68)},${Math.round(tint * .44)})`;
        ctx.fillRect(x, y, plank, 256);
        for (let line = 0; line < 90; line++) {
          const position = x + random() * plank;
          ctx.fillStyle = random() > .35 ? 'rgba(16,9,6,.11)' : 'rgba(201,151,100,.07)';
          ctx.fillRect(position, y + random() * 195, .45 + random(), 56 + random() * 115);
        }
        ctx.fillStyle = 'rgba(15,10,6,.55)';
        ctx.fillRect(x, y, plank, 1.2);
        ctx.fillRect(x, y, 1, 256);
        ctx.fillStyle = 'rgba(219,167,106,.11)';
        ctx.fillRect(x + 1.5, y + 1.5, 1, 254);
      }
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 3);
  return texture;
}

function clothTexture() {
  const texture = makeTexture(256, 256, (ctx, width, height) => {
    const random = randomGenerator(83);
    const data = ctx.createImageData(width, height);
    for (let x = 0; x < data.data.length; x += 4) {
      const shade = 204 + Math.floor(random() * 44);
      data.data[x] = shade;
      data.data[x + 1] = shade;
      data.data[x + 2] = shade;
      data.data[x + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 9);
  return texture;
}

function radialTexture(stops) {
  return makeTexture(128, 128, (ctx, width, height) => {
    const center = width / 2;
    const gradient = ctx.createRadialGradient(center, center, 0, center, center, center);
    for (const [offset, color] of stops) gradient.addColorStop(offset, color);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  });
}

function mesh(parent, geometry, finish, x = 0, y = 0, z = 0) {
  const object = new THREE.Mesh(geometry, finish);
  object.position.set(x, y, z);
  object.receiveShadow = true;
  parent.add(object);
  return object;
}

function box(parent, finish, width, height, depth, x, y, z) {
  return mesh(parent, new THREE.BoxGeometry(width, height, depth), finish, x, y, z);
}

function cylinder(parent, finish, top, bottom, height, x, y, z, segments = 20) {
  return mesh(parent, new THREE.CylinderGeometry(top, bottom, height, segments), finish, x, y, z);
}

function plane(parent, finish, width, height, x, y, z) {
  return mesh(parent, new THREE.PlaneGeometry(width, height), finish, x, y, z);
}

function extrude(parent, finish, points, height, baseY, bevel = .004) {
  const outline = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geometry = new THREE.ExtrudeGeometry(outline, {
    depth: height, bevelEnabled: bevel > 0, bevelThickness: bevel,
    bevelSize: bevel, bevelSegments: 2, curveSegments: 8,
  });
  geometry.rotateX(-Math.PI / 2);
  return mesh(parent, geometry, finish, 0, baseY, 0);
}

function makeTable(scene, palette) {
  const { wood, darkWood, black, brass, felt, cushion, leather } = palette;
  const table = new THREE.Group();
  scene.add(table);

  for (const x of [-.57, .57]) {
    for (const z of [-1.12, 1.12]) {
      box(table, darkWood, .183, .065, .211, x, .038, z).castShadow = true;
      box(table, brass, .166, .009, .194, x, .075, z);
      const leg = cylinder(table, wood, .117, .075, .45, x, .308, z, 4);
      leg.rotation.y = Math.PI / 4;
      leg.castShadow = true;
      box(table, wood, .225, .098, .242, x, .562, z).castShadow = true;
    }
  }
  box(table, black, 1.599, .048, 2.997, 0, .602, 0).castShadow = true;
  box(table, wood, 1.621, .12, 3.009, 0, .682, 0).castShadow = true;
  box(table, darkWood, 1.611, .045, 3.005, 0, .746, 0).castShadow = true;
  for (const side of [-1, 1]) {
    box(table, brass, 1.53, .0035, .0035, 0, .644, side * 1.506);
    box(table, brass, .0035, .0035, 2.93, side * .811, .644, 0);
  }

  const bedShape = new THREE.Shape([
    new THREE.Vector2(-.798, -1.471), new THREE.Vector2(.798, -1.471),
    new THREE.Vector2(.798, 1.471), new THREE.Vector2(-.798, 1.471),
  ]);
  for (const { x, z, radius } of POCKETS) {
    const opening = Math.min(radius + .003, .091);
    const hole = new THREE.Path();
    hole.absarc(x, -z, opening, 0, Math.PI * 2, true);
    bedShape.holes.push(hole);
    cylinder(table, black, opening * .975, opening * .74, .06, x, .765, z);
    const lip = mesh(table, new THREE.TorusGeometry(opening + .0005, .006, 8, 36), leather, x, .795, z);
    lip.rotation.x = -Math.PI / 2;
  }
  const bed = new THREE.ShapeGeometry(bedShape, 20);
  const positions = bed.getAttribute('position');
  const uv = bed.getAttribute('uv');
  for (let i = 0; i < positions.count; i++) {
    uv.setXY(i, positions.getX(i) / 1.596 + .5, positions.getY(i) / 2.942 + .5);
  }
  bed.rotateX(-Math.PI / 2);
  mesh(table, bed, felt, 0, SURFACE_Y, 0);

  const { halfWidth, halfLength, cornerOpening, sideOpening } = TABLE;
  const inlay = material(0xe1c991, .36, .12);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const points = (list) => list.map(([x, z]) => [x * side, z * end]);
      extrude(table, wood, points([
        [.725, .079], [.807, .069], [.807, 1.417], [.768, 1.448], [.725, 1.311],
      ]), .096, .749, .007).castShadow = true;
      extrude(table, cushion, points([
        [halfWidth, sideOpening], [.729, .078], [.735, 1.324], [halfWidth, halfLength - cornerOpening],
      ]), .036, .802, .006).castShadow = true;
      for (const z of [.292, .601, .916, 1.211]) {
        const diamond = box(table, inlay, .013, .0015, .013, side * .773, .854, end * z);
        diamond.rotation.y = Math.PI / 4;
      }
    }
    const points = (list) => list.map(([x, z]) => [x, z * side]);
    extrude(table, wood, points([
      [-.645, 1.408], [.645, 1.408], [.697, 1.503], [-.697, 1.503],
    ]), .096, .749, .007).castShadow = true;
    extrude(table, cushion, points([
      [cornerOpening - halfWidth, halfLength], [halfWidth - cornerOpening, halfLength],
      [.649, 1.418], [-.649, 1.418],
    ]), .036, .802, .006).castShadow = true;
    for (const x of [-.321, 0, .321]) {
      const diamond = box(table, inlay, .013, .0015, .013, x, .854, side * 1.464);
      diamond.rotation.y = Math.PI / 4;
    }
  }

  const clothMark = material(0x3d8669, .95);
  for (const z of [-TABLE.halfLength / 2, TABLE.halfLength / 2]) {
    cylinder(table, clothMark, .006, .006, .0006, 0, SURFACE_Y + .0006, z, 16);
  }

  const chalk = box(table, material(0x5d927b, .88), .021, .017, .021, -.777, .86, .44);
  chalk.rotation.y = .26;

  box(table, brass, .167, .034, .006, 0, .703, 1.508);
  const plaqueTexture = makeTexture(320, 64, (ctx, width, height) => {
    ctx.fillStyle = '#b68c52';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#614323';
    ctx.strokeRect(4, 4, width - 8, height - 8);
    ctx.fillStyle = '#3d291a';
    ctx.font = 'bold 30px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CLUBE DE SINUCA', width / 2, height / 2 + 1);
  });
  plane(table, material(0xffffff, .5, .15, plaqueTexture), .157, .025, 0, .703, 1.512);
}

function makeFixture(scene, palette) {
  const { brass, darkBrass } = palette;
  const shade = material(0x624522, .37, .45);
  const innerShade = material(0xe5a767, .39, .4);
  innerShade.emissive.setHex(0x9d531c);
  innerShade.emissiveIntensity = .45;
  innerShade.side = THREE.DoubleSide;
  const warmBulb = new THREE.MeshBasicMaterial({ color: 0xffddb0 });
  const bloom = new THREE.SpriteMaterial({
    map: radialTexture([[0, 'rgba(255,188,100,.22)'], [.38, 'rgba(251,161,83,.10)'], [1, 'rgba(255,166,81,0)']]),
    depthWrite: false, transparent: true, opacity: .59, fog: false,
  });

  const beam = cylinder(scene, darkBrass, .015, .015, 2.08, 0, 2.36, -.18);
  beam.rotation.x = Math.PI / 2;
  for (const z of [-1.02, -.18, .66]) {
    cylinder(scene, darkBrass, .011, .011, .21, 0, 2.26, z);
    cylinder(scene, brass, .044, .057, .051, 0, 2.166, z);
    const outer = new THREE.LatheGeometry([
      new THREE.Vector2(.218, 0), new THREE.Vector2(.221, .007), new THREE.Vector2(.209, .046),
      new THREE.Vector2(.186, .081), new THREE.Vector2(.148, .106), new THREE.Vector2(.098, .129),
      new THREE.Vector2(.052, .144), new THREE.Vector2(.047, .159),
    ], 48);
    mesh(scene, outer, shade, 0, 2.008, z);
    const interior = new THREE.CylinderGeometry(.047, .211, .116, 48, 1, true);
    mesh(scene, interior, innerShade, 0, 2.068, z);
    const rim = mesh(scene, new THREE.TorusGeometry(.219, .006, 9, 48), brass, 0, 2.012, z);
    rim.rotation.x = Math.PI / 2;
    mesh(scene, new THREE.SphereGeometry(.034, 18, 12), warmBulb, 0, 2.037, z).scale.y = .65;
    const halo = new THREE.Sprite(bloom);
    halo.position.set(0, 2.01, z);
    halo.scale.set(.55, .31, 1);
    scene.add(halo);

    const light = new THREE.SpotLight(0xffe2b3, 9.1, 5, .64, .83, 2);
    light.position.set(0, 1.999, z);
    light.target.position.set(0, SURFACE_Y, z);
    scene.add(light, light.target);
  }
  for (const z of [-.88, .50]) {
    cylinder(scene, darkBrass, .009, .009, .55, 0, 2.638, z);
    cylinder(scene, brass, .053, .045, .024, 0, 2.904, z);
  }
}

function posterTexture() {
  return makeTexture(320, 416, (ctx, width, height) => {
    ctx.fillStyle = '#304034';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#8b7954';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, width - 32, height - 32);
    ctx.strokeRect(23, 23, width - 46, height - 46);
    ctx.fillStyle = '#b7a378';
    ctx.beginPath();
    ctx.arc(width / 2, 200, 89, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#242b22';
    ctx.beginPath();
    ctx.arc(width / 2, 200, 72, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b7a378';
    ctx.beginPath();
    ctx.arc(width / 2, 198, 33, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#283022';
    ctx.font = 'bold 49px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('8', width / 2, 199);
    ctx.strokeStyle = '#ba9f72';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(54, 310);
    ctx.lineTo(266, 89);
    ctx.moveTo(266, 310);
    ctx.lineTo(54, 89);
    ctx.stroke();
    ctx.font = '17px Georgia, serif';
    ctx.fillStyle = '#b7a378';
    ctx.fillText('CLUBE DE SINUCA', width / 2, 356);
  });
}

function makeRoom(scene, palette) {
  const { wood, darkWood, brass, darkBrass, black } = palette;
  const floor = material(0xffffff, .72, 0, floorTexture());
  const floorMesh = plane(scene, floor, 8.2, 8.3, 0, 0, .10);
  floorMesh.rotation.x = -Math.PI / 2;
  const plaster = material(0x454a36, .92);
  const panelling = material(0x523c2b, .71, 0, palette.grain);
  const ceiling = material(0x373329, .87);
  box(scene, plaster, 7.9, 2.93, .18, 0, 1.46, -3.85);
  box(scene, plaster, .18, 2.93, 8, -3.80, 1.46, .08);
  box(scene, plaster, .18, 2.93, 8, 3.80, 1.46, .08);
  box(scene, plaster, 7.9, 2.93, .18, 0, 1.46, 4.01);
  box(scene, ceiling, 7.9, .07, 8.2, 0, 2.94, .08);

  box(scene, panelling, 7.47, .797, .048, 0, .398, -3.743);
  box(scene, darkWood, 7.47, .06, .075, 0, .825, -3.725);
  box(scene, wood, 7.47, .026, .078, 0, .854, -3.723);
  box(scene, darkWood, 7.47, .106, .074, 0, .055, -3.722);
  box(scene, panelling, 7.47, .797, .048, 0, .398, 3.904);
  box(scene, darkWood, 7.47, .06, .075, 0, .825, 3.884);
  box(scene, darkWood, 7.47, .106, .074, 0, .055, 3.885);
  for (let x = -3.40; x <= 3.42; x += .40) {
    box(scene, darkWood, .014, .718, .008, x, .433, -3.713);
    box(scene, darkWood, .014, .718, .008, x, .433, 3.875);
  }
  for (const side of [-1, 1]) {
    box(scene, panelling, .048, .797, 7.77, 3.69 * side, .398, .085);
    box(scene, darkWood, .075, .06, 7.77, 3.67 * side, .825, .085);
    box(scene, wood, .078, .026, 7.77, 3.67 * side, .854, .085);
    box(scene, darkWood, .074, .106, 7.77, 3.67 * side, .055, .085);
    for (let z = -3.55; z <= 3.95; z += .40) {
      box(scene, darkWood, .008, .718, .014, 3.66 * side, .433, z);
    }
  }

  const wallPoster = material(0xffffff, .85, 0, posterTexture());
  for (const x of [-1.84, 1.54]) {
    const width = x < 0 ? .47 : .50;
    box(scene, darkWood, width + .1, .72, .048, x, 1.76, -3.716);
    box(scene, brass, width + .044, .664, .013, x, 1.76, -3.686);
    plane(scene, wallPoster, width, .626, x, 1.76, -3.677);
  }

  const window = material(0x3d453d, .24, .20);
  window.emissive.setHex(0x1f2b26);
  window.emissiveIntensity = .65;
  box(scene, darkWood, 1.44, 1.19, .076, -.05, 1.83, -3.704);
  box(scene, darkBrass, 1.36, 1.10, .02, -.05, 1.83, -3.658);
  box(scene, window, 1.30, 1.04, .02, -.05, 1.83, -3.643);
  for (const x of [-.464, -.05, .364]) {
    box(scene, darkWood, .023, 1.05, .024, x, 1.83, -3.627);
  }
  for (const y of [1.66, 2.005]) {
    box(scene, darkWood, 1.31, .027, .022, -.05, y, -3.627);
  }
  box(scene, wood, 1.51, .050, .15, -.05, 1.257, -3.685);

  box(scene, darkWood, 1.13, 2.26, .091, -.82, 1.13, 3.865);
  box(scene, wood, .99, 2.151, .068, -.82, 1.075, 3.808);
  for (const y of [.42, 1.14, 1.78]) {
    box(scene, darkWood, .828, .527, .012, -.82, y, 3.767);
    box(scene, wood, .779, .475, .016, -.82, y, 3.761);
  }
  cylinder(scene, darkBrass, .029, .029, .014, -.43, .99, 3.757).rotation.x = Math.PI / 2;
  mesh(scene, new THREE.SphereGeometry(.021, 16, 9), brass, -.43, .99, 3.727);

  const wallGlow = new THREE.MeshBasicMaterial({
    map: radialTexture([[0, 'rgba(217,135,55,.42)'], [.43, 'rgba(194,101,32,.16)'], [1, 'rgba(170,95,25,0)']]),
    transparent: true, depthWrite: false, color: 0xffffff,
  });
  const bulb = new THREE.MeshBasicMaterial({ color: 0xfac782 });
  for (const x of [-2.76, 2.45]) {
    plane(scene, wallGlow, 1.80, 2.00, x, 1.90, -3.741);
    cylinder(scene, darkBrass, .084, .084, .025, x, 1.71, -3.724).rotation.x = Math.PI / 2;
    cylinder(scene, brass, .012, .012, .21, x, 1.71, -3.618).rotation.x = Math.PI / 2;
    cylinder(scene, brass, .014, .014, .16, x, 1.78, -3.512);
    cylinder(scene, bulb, .055, .080, .16, x, 1.92, -3.512, 24);
    cylinder(scene, darkBrass, .058, .056, .009, x, 2.002, -3.512, 24);
    cylinder(scene, darkBrass, .083, .080, .011, x, 1.835, -3.512, 24);
    const light = new THREE.PointLight(0xffb36b, 10, 3, 2);
    light.position.set(x, 1.91, -3.40);
    scene.add(light);
  }

  const upholstery = material(0x493523, .53);
  const binding = material(0x674a34, .56);
  box(scene, wood, 2.78, .455, .636, -.10, .254, -3.30).castShadow = true;
  box(scene, darkWood, 2.82, .132, .645, -.10, .103, -3.29);
  box(scene, upholstery, 2.77, .133, .585, -.10, .486, -3.29);
  for (let x = -1.401; x <= 1.28; x += .103) {
    const padding = cylinder(scene, upholstery, .057, .057, .327, x, .689, -3.55, 10);
    padding.scale.z = .83;
  }
  box(scene, binding, 2.79, .031, .085, -.10, .856, -3.551);

  const cueWood = material(0xd79756, .44);
  box(scene, wood, .12, .085, .75, 3.59, .52, -2.22);
  box(scene, wood, .12, .092, .75, 3.59, 1.74, -2.22);
  for (let i = 0; i < 6; i++) {
    const z = -2.51 + .114 * i;
    cylinder(scene, cueWood, .006, .012, 1.35, 3.505, 1.21, z, 10);
    cylinder(scene, black, .0125, .0135, .30, 3.505, .66, z, 10);
  }
  for (const x of [-2.75, 2.70]) {
    cylinder(scene, wood, .298, .292, .058, x, .675, -2.70, 24).castShadow = true;
    cylinder(scene, darkBrass, .029, .038, .63, x, .345, -2.70, 16);
    cylinder(scene, black, .147, .173, .035, x, .036, -2.70, 24);
  }

  const moonlight = new THREE.PointLight(0x98c3a8, 9.1, 5.4, 1.8);
  moonlight.position.set(1.66, 2.54, -1.92);
  scene.add(moonlight);
}

function ballTexture(number) {
  return makeTexture(512, 256, (ctx, width, height) => {
    const isStripe = number > 8;
    const color = BALL_COLORS[isStripe ? number - 8 : number];
    ctx.fillStyle = isStripe ? '#fbf1dc' : color;
    ctx.fillRect(0, 0, width, height);
    if (isStripe) {
      ctx.fillStyle = color;
      ctx.fillRect(0, height * .315, width, height * .37);
    }
    for (const x of [width * .25, width * .75]) {
      ctx.fillStyle = '#fff6e3';
      ctx.beginPath();
      ctx.ellipse(x, height * .5, 20, 22, 0, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = '#171411';
      ctx.font = 'bold 26px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(number), x, height * .5 + 1);
    }
  });
}

function makeBalls(scene) {
  const sphere = new THREE.SphereGeometry(BALL_RADIUS, 32, 20);
  const disk = new THREE.PlaneGeometry(BALL_RADIUS * 3.25, BALL_RADIUS * 3.25);
  disk.rotateX(-Math.PI / 2);
  const shadow = new THREE.MeshBasicMaterial({
    color: 0x000000,
    map: radialTexture([[0, 'rgba(0,0,0,.78)'], [.34, 'rgba(0,0,0,.56)'], [1, 'rgba(0,0,0,0)']]),
    transparent: true, depthWrite: false,
  });
  return Array.from({ length: 16 }, (_, number) => {
    const finish = new THREE.MeshPhysicalMaterial({
      color: number === 0 ? BALL_COLORS[0] : 0xffffff,
      map: number === 0 ? null : ballTexture(number),
      roughness: .215, clearcoat: .80, clearcoatRoughness: .12,
    });
    const ball = mesh(scene, sphere, finish);
    ball.rotation.set(.65 + (number % 4) * .13, (number % 5 - 2) * .23, 0);
    ball.castShadow = true;
    return { ball, shadow: mesh(scene, disk, shadow), previous: null };
  });
}

function makeCue(scene, palette) {
  const group = new THREE.Group();
  const ash = material(0xe4b77d, .37, 0, palette.grain);
  ash.emissive.setHex(0x624326);
  ash.emissiveIntensity = .18;
  const ferrule = material(0xffefd0, .24);
  const tip = material(0x476963, .87);
  const butt = material(0x62402a, .42, 0, palette.grain);
  const roundedTip = new THREE.SphereGeometry(CUE_TIP_RADIUS, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  mesh(group, roundedTip, tip, 0, CUE_TIP_RADIUS, 0);
  cylinder(group, ferrule, .0062, .006, .017, 0, .0145, 0, 16);
  cylinder(group, ash, .012, .0062, .773, 0, .4095, 0, 20).castShadow = true;
  cylinder(group, butt, .014, .012, .305, 0, .9485, 0, 20);
  cylinder(group, palette.black, .0142, .0138, .236, 0, 1.208, 0, 20);
  cylinder(group, butt, .014, .014, .103, 0, 1.3745, 0, 20);
  for (const y of [.798, 1.096, 1.324, 1.415]) {
    cylinder(group, palette.brass, .014, .014, .004, 0, y, 0, 20);
  }
  cylinder(group, palette.black, .014, .0135, .015, 0, 1.432, 0, 20);
  scene.add(group);
  return group;
}

function setCuePose(cue, position, axis) {
  const { targetX, targetZ, dx, dz, elevation = .091, tipX = 0, tipY = 0, pull = 0, strikeProgress = 0 } = cue;
  const rise = Math.sin(elevation);
  const reach = Math.cos(elevation);
  axis.set(-dx * reach, rise, -dz * reach);

  // The contact coordinates use the plane perpendicular to the cue shaft.
  const depth = Math.sqrt(Math.max(0, 1 - tipX * tipX - tipY * tipY));
  const nx = axis.x * depth - dz * tipX + dx * rise * tipY;
  const ny = axis.y * depth + reach * tipY;
  const nz = axis.z * depth + dx * tipX + dz * rise * tipY;

  // The center of the rounded leather tip sits one tip radius beyond the ball.
  const radius = BALL_RADIUS + CUE_TIP_RADIUS;
  const gap = .022 * (1 - strikeProgress) + pull * .21;
  position.set(targetX + nx * radius, SURFACE_Y + BALL_RADIUS + ny * radius, targetZ + nz * radius);
  position.addScaledVector(axis, gap - CUE_TIP_RADIUS);
}

function makeGuide(scene) {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  const strip = new THREE.PlaneGeometry(1, 1);
  strip.rotateX(-Math.PI / 2);
  const overlay = (color, opacity, extra = {}) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, fog: false, ...extra,
  });
  const line = (color, opacity) => {
    const object = new THREE.Mesh(strip, overlay(color, opacity));
    object.renderOrder = 3;
    group.add(object);
    return object;
  };
  const aim = line(0xfff4dc, .62);
  const object = line(0xf6c968, .9);
  const deflection = line(0xfff4dc, .4);
  const bounce = line(0xfff4dc, .32);
  const ghostRing = new THREE.Mesh(new THREE.RingGeometry(BALL_RADIUS * .88, BALL_RADIUS, 48), overlay(0xfff4dc, .9, { side: THREE.DoubleSide }));
  const ghostBall = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 24, 14), overlay(0xfff4dc, .13));
  const marker = new THREE.Mesh(new THREE.RingGeometry(BALL_RADIUS * .55, BALL_RADIUS * .7, 32), overlay(0xfff4dc, .55));
  marker.geometry.rotateX(-Math.PI / 2);
  for (const item of [ghostRing, ghostBall, marker]) {
    item.renderOrder = 4;
    group.add(item);
  }
  const lineY = SURFACE_Y + .0012;

  function place(item, ax, az, dx, dz, length, width) {
    item.visible = length > .003;
    if (!item.visible) return;
    item.position.set(ax + dx * length / 2, lineY, az + dz * length / 2);
    item.rotation.set(0, Math.atan2(dx, dz), 0);
    item.scale.set(width, 1, length);
  }

  // options: { reach, object: 'short' | 'full' | false, objectScale, deflection, bounce }
  // `reach` is the length of line the player actually sees.
  function update(guide, cueBall, view, options) {
    group.visible = Boolean(guide && options && cueBall && !cueBall.pocketed);
    if (!group.visible) return;
    const { x, z, dx, dz } = guide;
    const startX = cueBall.x + dx * BALL_RADIUS;
    const startZ = cueBall.z + dz * BALL_RADIUS;
    const travel = Math.max(0, (x - startX) * dx + (z - startZ) * dz);
    // From the aiming camera, the cue ball hides the felt just in front of it. The line
    // starts where it comes out from behind the ball, so its visible length stays the same.
    const cameraDistance = (cueBall.x - view.position.x) * dx + (cueBall.z - view.position.z) * dz;
    const cameraHeight = view.position.y - SURFACE_Y;
    const ballTop = BALL_RADIUS * 2;
    const hidden = cameraDistance > 0 && cameraHeight > ballTop * 1.05
      ? Math.max(0, cameraDistance * ballTop / (cameraHeight - ballTop) - BALL_RADIUS)
      : 0;
    const from = Math.min(hidden, travel);
    const until = Math.min(travel, hidden + options.reach);
    const reached = travel <= hidden + options.reach;
    place(aim, startX + dx * from, startZ + dz * from, dx, dz, until - from, .0045);

    const hitBall = guide.kind === 'ball' && reached;
    ghostRing.visible = ghostBall.visible = hitBall;
    marker.visible = !hitBall && reached;
    object.visible = deflection.visible = bounce.visible = false;
    if (hitBall) {
      ghostBall.position.set(x, SURFACE_Y + BALL_RADIUS, z);
      ghostRing.position.copy(ghostBall.position);
      ghostRing.quaternion.copy(view.quaternion);
      if (options.object) {
        const short = (.05 + .42 * guide.objectShare) * (options.objectScale ?? 1);
        const length = options.object === 'full' ? Math.max(short, guide.objectTravel - BALL_RADIUS) : short;
        place(object, guide.targetX + guide.objectX * BALL_RADIUS, guide.targetZ + guide.objectZ * BALL_RADIUS,
          guide.objectX, guide.objectZ, length, .0055);
      }
      if (options.deflection && guide.cueShare > .03) {
        place(deflection, x, z, guide.cueX, guide.cueZ, .04 + .3 * guide.cueShare, .0036);
      }
    } else if (reached) {
      marker.position.set(x, lineY + .0002, z);
      if (options.bounce && guide.kind === 'rail') place(bounce, x, z, guide.bounceX, guide.bounceZ, .3, .0036);
    }
  }

  return update;
}

// Table markers for online play: the cue ball in hand, the head string and the called pocket.
function makeMarkers(scene) {
  const overlay = (color, opacity) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, fog: false,
  });
  const ghostFinish = overlay(0xfff6df, .5);
  const ghost = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 28, 16), ghostFinish);
  const ghostRing = new THREE.Mesh(new THREE.RingGeometry(BALL_RADIUS * 1.05, BALL_RADIUS * 1.3, 40), overlay(0xfff6df, .7));
  ghostRing.geometry.rotateX(-Math.PI / 2);
  const kitchenLine = new THREE.Mesh(new THREE.PlaneGeometry(TABLE.halfWidth * 2, .004), overlay(0xfff6df, .45));
  kitchenLine.geometry.rotateX(-Math.PI / 2);
  kitchenLine.position.set(0, SURFACE_Y + .001, HEAD_STRING);
  const kitchenShade = new THREE.Mesh(
    new THREE.PlaneGeometry(TABLE.halfWidth * 2, TABLE.halfLength - HEAD_STRING),
    overlay(0xfff6df, .06),
  );
  kitchenShade.geometry.rotateX(-Math.PI / 2);
  kitchenShade.position.set(0, SURFACE_Y + .0008, (HEAD_STRING + TABLE.halfLength) / 2);
  const pocketRing = new THREE.Mesh(new THREE.TorusGeometry(1, .09, 10, 48), overlay(0xf3c76b, .95));
  pocketRing.rotation.x = -Math.PI / 2;
  for (const item of [ghost, ghostRing, kitchenLine, kitchenShade, pocketRing]) {
    item.renderOrder = 4;
    item.visible = false;
    scene.add(item);
  }

  return function update({ placement = null, kitchen = false, calledPocket = null, elapsed = 0 }) {
    ghost.visible = ghostRing.visible = Boolean(placement);
    if (placement) {
      ghost.position.set(placement.x, SURFACE_Y + BALL_RADIUS, placement.z);
      ghostRing.position.set(placement.x, SURFACE_Y + .0012, placement.z);
      const color = placement.valid ? 0xfff6df : 0xe0533a;
      ghostFinish.color.setHex(color);
      ghostRing.material.color.setHex(color);
    }
    kitchenLine.visible = kitchenShade.visible = kitchen;
    const pocket = POCKETS[calledPocket];
    pocketRing.visible = Boolean(pocket);
    if (pocket) {
      const radius = pocket.radius + .012 + Math.sin(elapsed * 4) * .004;
      pocketRing.position.set(pocket.x, SURFACE_Y + .006, pocket.z);
      pocketRing.scale.set(radius, radius, radius);
    }
  };
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.23;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x181b12);
  scene.fog = new THREE.FogExp2(0x181b12, .051);
  const view = new THREE.PerspectiveCamera(53, 1, .037, 29);
  view.rotation.order = 'YXZ';
  const foreground = new THREE.Scene();
  const foregroundView = new THREE.PerspectiveCamera(53, 1, .037, 4);
  const carryLight = new THREE.DirectionalLight(0xffe3b5, 1.65);
  carryLight.position.set(-.9, 1.8, -.5);
  foreground.add(carryLight, new THREE.HemisphereLight(0xf6e6cc, 0x685444, 1.25));

  const grain = grainTexture();
  const palette = {
    grain,
    wood: material(0x824c2e, .36, .02, grain),
    darkWood: material(0x553520, .48, 0, grain),
    black: material(0x211a16, .66),
    brass: material(0xb18b50, .33, .52),
    darkBrass: material(0x765936, .44, .48),
    felt: material(0x196c53, .93, 0, clothTexture()),
    cushion: material(0x28694d, .84),
    leather: material(0x292019, .63),
  };
  const sky = new THREE.HemisphereLight(0xd8d8b8, 0x6b5a3c, 1.32);
  const shadowLight = new THREE.DirectionalLight(0xffdeb4, 1.38);
  shadowLight.position.set(-2.75, 4.80, 3.35);
  shadowLight.target.position.set(0, .55, 0);
  shadowLight.castShadow = true;
  shadowLight.shadow.mapSize.set(1024, 1024);
  shadowLight.shadow.camera.left = shadowLight.shadow.camera.bottom = -3.2;
  shadowLight.shadow.camera.right = shadowLight.shadow.camera.top = 3.2;
  shadowLight.shadow.camera.near = .4;
  shadowLight.shadow.camera.far = 11;
  shadowLight.shadow.bias = -.0002;
  shadowLight.shadow.normalBias = .009;
  scene.add(sky, shadowLight, shadowLight.target);

  makeRoom(scene, palette);
  makeTable(scene, palette);
  makeFixture(scene, palette);
  const models = makeBalls(scene);
  const cueModel = makeCue(scene, palette);
  const updateGuide = makeGuide(scene);
  const updateMarkers = makeMarkers(scene);
  const raycaster = new THREE.Raycaster();
  const tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(SURFACE_Y + BALL_RADIUS));
  const pointer = new THREE.Vector2();
  const hit = new THREE.Vector3();
  const heldCueModel = cueModel.clone();
  foreground.add(heldCueModel);
  const rollAxis = new THREE.Vector3();
  const spin = new THREE.Quaternion();
  const cueDirection = new THREE.Vector3();
  const holdDirection = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let width = 0;
  let height = 0;
  let pixelRatio = 0;

  function render({
    camera, balls, cue, heldCue = false, guide = null, guideOptions = null,
    placement = null, kitchen = false, calledPocket = null, elapsed = 0,
  }) {
    const nextWidth = Math.max(canvas.clientWidth, 1);
    const nextHeight = Math.max(canvas.clientHeight, 1);
    const nextRatio = Math.min(window.devicePixelRatio || 1, 1.75);
    if (width !== nextWidth || height !== nextHeight || pixelRatio !== nextRatio) {
      width = nextWidth;
      height = nextHeight;
      pixelRatio = nextRatio;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      view.aspect = width / height;
      view.fov = 53 + Math.max(0, 1 - view.aspect) * 25;
      view.updateProjectionMatrix();
      foregroundView.aspect = view.aspect;
      foregroundView.fov = view.fov;
      foregroundView.updateProjectionMatrix();

      const verticalScale = Math.tan(THREE.MathUtils.degToRad(view.fov / 2));
      const horizontalScale = verticalScale * view.aspect;
      const tipDepth = 1.43;
      const gripDepth = .38;
      heldCueModel.position.set(.51 * horizontalScale * tipDepth, -.29 * verticalScale * tipDepth, -tipDepth);
      holdDirection.set(.95 * horizontalScale * gripDepth, -1.05 * verticalScale * gripDepth, -gripDepth);
      holdDirection.sub(heldCueModel.position).normalize();
      heldCueModel.quaternion.setFromUnitVectors(up, holdDirection);
    }
    view.position.set(camera.x, camera.y, camera.z);
    view.rotation.set(camera.pitch, -camera.yaw, camera.roll || 0);
    view.updateMatrixWorld();
    updateGuide(cue ? guide : null, balls[0], view, guideOptions);
    updateMarkers({ placement, kitchen, calledPocket, elapsed });

    for (const data of balls) {
      const model = models[data.number];
      model.ball.visible = model.shadow.visible = !data.pocketed;
      if (data.pocketed) {
        model.previous = null;
        continue;
      }
      model.ball.position.set(data.x, SURFACE_Y + BALL_RADIUS, data.z);
      model.shadow.position.set(data.x, SURFACE_Y + .0003, data.z);
      if (model.previous) {
        const dx = data.x - model.previous.x;
        const dz = data.z - model.previous.z;
        const distance = Math.hypot(dx, dz);
        if (distance > .00005 && distance < .23) {
          rollAxis.set(dz / distance, 0, -dx / distance);
          spin.setFromAxisAngle(rollAxis, distance / BALL_RADIUS);
          model.ball.quaternion.premultiply(spin);
        }
        model.previous.set(data.x, data.z);
      } else {
        model.previous = new THREE.Vector2(data.x, data.z);
      }
    }

    cueModel.visible = Boolean(cue);
    if (cue) {
      setCuePose(cue, cueModel.position, cueDirection);
      cueModel.quaternion.setFromUnitVectors(up, cueDirection);
    }
    renderer.render(scene, view);
    if (heldCue) {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(foreground, foregroundView);
      renderer.autoClear = true;
    }
  }

  function dispose() {
    const resources = new Set();
    scene.traverse((object) => {
      if (object.geometry) resources.add(object.geometry);
      if (object.shadow) resources.add(object.shadow);
      if (object.material) {
        resources.add(object.material);
        if (object.material.map) resources.add(object.material.map);
      }
    });
    for (const resource of resources) resource.dispose();
    renderer.dispose();
  }

  // Where a point on the screen (-1..1 on both axes) lands on the table, at ball-center height.
  function pickTable(x, y) {
    pointer.set(x, y);
    raycaster.setFromCamera(pointer, view);
    return raycaster.ray.intersectPlane(tablePlane, hit) ? { x: hit.x, z: hit.z } : null;
  }

  return { render, dispose, pickTable };
}
