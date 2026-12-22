// Furnish the existing rooms without changing their seats, doors or walkable cells.
export const DETAIL_PROPS = 'Book_Group_01 Book_Group_03 Folder_Holder_01 FolderTray_01 Laptop_01 Cup_Pens_01 Desklamp_01 Computer_Mousepad_01 Computer_Mouse_01 Kitchen_CounterSink_Dishes_01 Microwave_01 Toaster_01 Dishes_01 Cake_01 Coffee_Tray_01_Full CorkBoard_01 CoatRack_01 Fire_Extinguisher_01 Cart_01 Rug_01'.split(' ');

// Colour clothing through the skeleton's torso weights, preserving faces, hair and hands.
export function dressHuman(THREE, model, look) {
  const colours = { hermes: '#357fbd', openclaw: '#bf4e32', cortex: '#8158a6', zero: '#343941', jarvis: '#3e4147' };
  if (!colours[look]) return;
  const colour = new THREE.Color(colours[look]);
  model.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const geometry = mesh.geometry.clone(), indices = geometry.getAttribute('skinIndex'), weights = geometry.getAttribute('skinWeight');
    if (!indices || !weights) return;
    const values = new Float32Array(indices.count * 4);
    for (let i = 0; i < indices.count; i++) {
      let torso = 0;
      for (let j = 0; j < 4; j++) {
        const bone = mesh.skeleton.bones[indices.getComponent(i,j)];
        if (bone && /spine|clavicle|upperarm/i.test(bone.name)) torso += weights.getComponent(i,j);
      }
      values.set([colour.r,colour.g,colour.b,Math.min(1,Math.max(0,(torso-.35)/.45))],i*4);
    }
    geometry.setAttribute('wardrobe',new THREE.BufferAttribute(values,4)); mesh.geometry = geometry;
    mesh.userData.officeWardrobe = true;
    const restyle = original => {
      const material = original.clone();
      material.onBeforeCompile = shader => {
        shader.vertexShader = 'attribute vec4 wardrobe; varying vec4 vWardrobe;\n' + shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvWardrobe = wardrobe;');
        shader.fragmentShader = 'varying vec4 vWardrobe;\n' + shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\nfloat clothShade = clamp(dot(diffuseColor.rgb,vec3(.299,.587,.114))*1.5,.5,1.0);\ndiffuseColor.rgb = mix(diffuseColor.rgb,vWardrobe.rgb*clothShade,vWardrobe.a);');
      };
      material.customProgramCacheKey = () => 'human-wardrobe-v1'; return material;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(restyle) : restyle(mesh.material);
  });
}

export function disposeHuman(model) {
  model.traverse(mesh => {
    if (mesh.userData.officeAccessory) { mesh.geometry.dispose(); mesh.material.dispose(); }
    if (mesh.userData.officeWardrobe) {
      mesh.geometry.dispose();
      for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) material.dispose();
    }
    if (mesh.isSkinnedMesh) mesh.skeleton.dispose();
  });
}

// Seat animations supply the legs and breathing; two-bone arm posing adds typing.
export function typeAtDesk(THREE, agent, time) {
  if (agent.mode !== 'sit' || agent.animName !== 'work' || !['working','thinking'].includes(agent.status)) return;
  const body = agent.body;
  if (!body.typingArms) {
    const bones = new Map(); body.model.traverse(o => { if (o.isBone) bones.set(o.name,o); });
    body.typingArms = ['L','R'].map(side => ({
      index: bones.get('index_01_'+side.toLowerCase()), pinky: bones.get('pinky_01_'+side.toLowerCase()), upper: bones.get('UpperArm_'+side), elbow: bones.get('lowerarm_'+side.toLowerCase()), hand: bones.get('Hand_'+side), side: side === 'L' ? 1 : -1,
    })).filter(a => a.upper && a.elbow && a.hand);
  }
  const position = bone => bone.getWorldPosition(new THREE.Vector3());
  const pointBone = (bone, child, target) => {
    const origin = position(bone), current = position(child).sub(origin).normalize(), next = target.clone().sub(origin).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(current,next);
    const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    const world = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(turn);
    bone.quaternion.copy(parent.invert().multiply(world)); bone.updateMatrixWorld(true);
  };
  body.model.updateMatrixWorld(true);
  for (const arm of body.typingArms) {
    const shoulder = position(arm.upper), elbow = position(arm.elbow), hand = position(arm.hand);
    const l1 = shoulder.distanceTo(elbow), l2 = elbow.distanceTo(hand);
    const target = agent.group.localToWorld(arm.pinky ? new THREE.Vector3(arm.side*.12,.81 + Math.sin(time*12+arm.side)*.006,.41) : new THREE.Vector3(arm.side*.17,.79 + Math.sin(time*12+arm.side)*.008,.45));
    const axis = target.clone().sub(shoulder), distance = Math.min(l1+l2-.003,Math.max(Math.abs(l1-l2)+.003,axis.length())); axis.normalize();
    target.copy(shoulder).addScaledVector(axis,distance);
    const pole = agent.group.localToWorld(new THREE.Vector3(arm.side*.35,.75,.15)).sub(shoulder);
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    const along = (l1*l1-l2*l2+distance*distance)/(2*distance);
    const bend = Math.sqrt(Math.max(0,l1*l1-along*along));
    const desiredElbow = shoulder.clone().addScaledVector(axis,along).addScaledVector(pole,bend);
    pointBone(arm.upper,arm.elbow,desiredElbow); pointBone(arm.elbow,arm.hand,target);
    // Hands with separate fingers lie flat over the keys: knuckles ahead, thumbs towards each other.
    if (arm.pinky && arm.index) {
      const frame = (ahead, across) => { const z = ahead.clone().normalize(), y = z.clone().cross(across).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)); };
      const wrist = position(arm.hand), index = position(arm.index), pinky = position(arm.pinky), facing = agent.group.getWorldQuaternion(new THREE.Quaternion());
      const now = frame(index.clone().add(pinky).multiplyScalar(.5).sub(wrist), index.clone().sub(pinky));
      const want = frame(new THREE.Vector3(-arm.side*.18,-.16,1).applyQuaternion(facing), new THREE.Vector3(-arm.side,0,0).applyQuaternion(facing));
      const world = arm.hand.getWorldQuaternion(new THREE.Quaternion()).premultiply(want.multiply(now.invert()));
      arm.hand.quaternion.copy(arm.hand.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world)); arm.hand.updateMatrixWorld(true);
    }
  }
}

export function furnishInterior({ THREE, world, place, topOf, detailBox, std, ROOMS, DESKS }) {
  const prop = (name, x, z, opts = {}) => place(name, x, z, opts.rot || 0, opts);
  // Books, folders and personal objects make every workstation different.
  for (const [x, z, desk] of DESKS) {
    const y = topOf(desk);
    prop('Desklamp_01', x + .13, z + .36, { y, scale: .65 });
    prop('Cup_Pens_01', x + .82, z + .27, { y, scale: .75 });
    prop('Computer_Mousepad_01', x + .84, z + .8, { y: y + .006, scale: .75 });
    prop('Computer_Mouse_01', x + .84, z + .8, { y: y + .014, scale: .75 });
    prop('FolderTray_01', x + .07, z + .82, { y, scale: .65 });
  }
  // Executive bookshelves, with multicoloured books on every shelf.
  for (const x of [.65, 1.6, 7.4, 8.35]) {
    for (const y of [.3, .64, .99]) prop(x > 5 ? 'Book_Group_01' : 'Book_Group_03', x, 12.55, { y, scale: .8 });
    prop('Plant_01', x, 12.35, { y: 1.32, scale: .38 });
    // Individual coloured spines avoid a repeated white-book texture at close range.
    for (const y of [.29,.68,1.08]) for (let i=0;i<8;i++) {
      detailBox(.055,.17+(i%3)*.025,.13,['#476c80','#b06648','#879166','#dbc38a','#514c64'][i%5],x-.27+i*.075,y+.1,12.64);
    }
  }
  for (const [x,z,table] of [[2.6,14.5,'Table_01'],[3.4,14.5,'Table_01'],[3.8,21,'Table_Conference_02'],[5.2,21,'Table_Conference_02']]) {
    const y = topOf(table);
    prop('Laptop_01', x, z, { y, scale: .75 });
    prop('Book_Group_03', x + .2, z + .2, { y, scale: .38 });
  }
  // Reception desk accessories.
  const reception = topOf('Desk_06');
  prop('Laptop_01', 21, 20.3, { y: reception, rot: 2 });
  prop('Cup_Pens_01', 21.7, 20.45, { y: reception });
  prop('CoatRack_01', 25.5, 23.35);
  prop('Book_Group_03', 20, 23.4, { y: topOf('CoffeeTable_02'), scale: .55 });
  // Fully equipped kitchen: sink beside the counters, appliances on top, snacks on the island.
  prop('Kitchen_CounterSink_Dishes_01', 14.35, 18.4);
  prop('Microwave_01', 13.35, 18.4, { y: topOf('Kitchen_Counter_01'), scale: .6 });
  prop('Toaster_01', 12.95, 18.4, { y: topOf('Kitchen_Counter_01'), scale: .6 });
  for (const [name, x] of [['Dishes_01', 14.45], ['Cake_01', 15], ['Coffee_Tray_01_Full', 15.55]]) prop(name, x, 21.5, { y: .68, scale: .65 });
  // Archive shelf and a utility cart beside the vault.
  prop('Shelf_06', 25.6, 15.8, { rot: 3, scale: .8 });
  for (const y of [.25,.65,1]) prop('Folder_Holder_01', 25.6, 15.8, { y, scale: .7 });
  prop('Cart_01', 21.6, 16.7);
  prop('CardboardBox_01', 21.6, 16.7, { y: .48, scale: .6 });
  // Warm wall caps and door jambs add thickness to the cutaway architecture.
  for (const r of ROOMS) {
    prop('Plant_04', r.x + .4, r.z + r.d - .5, { scale: .75 });
    if (r.z === 0) {
      prop('Clock_01', r.x + r.w - .7, .19, { y: 1.35, scale: .7 });
      prop('Poster_01', r.x + .75, .18, { y: .9, scale: .7 });
    }
    const plaque = document.createElement('div');
    plaque.className = 'room-sign'; plaque.textContent = r.name;
    document.getElementById('labels').appendChild(plaque);
    r.sign = plaque; r.signPosition = new THREE.Vector3(r.x + r.w / 2, r.z === 0 ? 2.03 : 1.16, r.z + .13);
  }
  // Keep the corridors clear: ornaments are attached to their room-side edge.
  for (const [x,z] of [[.18,7.7],[.18,19.2],[12.18,1.4]]) prop('Fire_Extinguisher_01', x, z, { y: .35, scale: .75 });
  for (const r of ROOMS) {
    if (r.x !== 0 && r.z !== 0) continue; // the right wing's inner walls are glass
    const trim = new THREE.Mesh(new THREE.BoxGeometry(r.w-.2,.045,.2), std('#d9c9b1'));
    trim.position.set(r.x+r.w/2, r.z === 0 ? 1.96 : 1.1, r.z); world.add(trim);
  }
}

// The grounds around the building. Everything here is outside the walkable grid and the light bake.
export function buildCampus({ THREE, world, place, fit, mergeGeometries, std, W, D, entrance }) {
  const parts = new Map(); // colour -> geometries, merged into one mesh each
  const add = (colour, geometry, x, y, z) => {
    geometry.translate(x, y, z);
    if (!parts.has(colour)) parts.set(colour, []);
    parts.get(colour).push(geometry);
  };
  const box = (w, h, d, colour, x, y, z) => add(colour, new THREE.BoxGeometry(w, h, d), x, y, z);
  const prop = (name, x, z, size, rot = 0, y = 0) => {
    const group = place(name, x, z, rot, { y, scale: fit(name, size) });
    group.traverse(o => { o.userData.outside = true; });
  };
  // Pine trees frame the left, back and right sides; the entrance stays open.
  const pines = [];
  for (let z = -2; z <= D + 3; z += 2.3) pines.push([-3, z], [-5.4, z + 1.1]);
  for (let x = -1; x <= W + 1; x += 2.3) pines.push([x, -3.4], [x + 1.1, -5.8]);
  for (let z = -1; z <= D; z += 2.3) {
    if (Math.abs(z - entrance.z) > 3.5) pines.push([W + 3.4, z], [W + 5.8, z + 1.1]);
  }
  pines.forEach(([x, z], i) => {
    const s = .85 + (i * 37 % 10) / 22;
    add('#5a4330', new THREE.CylinderGeometry(.11 * s, .15 * s, .6 * s, 6), x, .3 * s, z);
    for (let tier = 0; tier < 3; tier++) add(i % 3 ? '#2f5538' : '#264a33', new THREE.ConeGeometry((.95 - tier * .22) * s, 1.05 * s, 7), x, (.95 + tier * .55) * s, z);
  });
  // Front-left stone planter bed with hedges and benches.
  box(8.4, .08, 3, '#4a3828', 4.8, 0, 26.4);
  for (const z of [24.85, 27.95]) box(8.7, .3, .22, '#a7a49a', 4.8, .1, z);
  for (const x of [.55, 9.05]) box(.22, .3, 2.9, '#a7a49a', x, .1, 26.4);
  for (const x of [1.6, 3.7, 5.8, 7.9]) prop('Small_Hedge_01', x, 25.7, 1.5, 0, .03);
  for (const x of [2.7, 6.9]) prop('Benchseat_01', x, 28.9, 1.6, 2);
  // Front-right patio: wooden deck, pergola, meeting table and cafe table.
  box(10, .09, 5.4, '#9a6c44', 20.6, 0, 27.4);
  for (let z = 25; z < 30; z += .45) box(10, .005, .025, '#6f4a2c', 20.6, .048, z);
  for (const x of [17.6, 23]) for (const z of [25.1, 29]) box(.16, 2.2, .16, '#7a5233', x, 1.1, z);
  for (const z of [25.1, 29]) box(5.9, .16, .14, '#7a5233', 20.3, 2.22, z);
  for (let x = 17.6; x <= 23.1; x += .6) box(.1, .08, 4.4, '#8d6240', x, 2.34, 27.05);
  prop('Table_Conference_01', 20.3, 27.1, 2.8, 0, .05);
  for (const x of [19.4, 21.2]) { prop('Chair_04', x, 26, .8, 0, .05); prop('Chair_04', x, 28.2, .8, 2, .05); }
  prop('Table_Round_01', 24.4, 27.4, 1.2, 0, .05);
  prop('Chair_09', 23.5, 27.4, .7, 1, .05); prop('Chair_09', 25.3, 27.4, .7, 3, .05);
  // Right-side covered entrance: posts, glass canopy.
  const z = entrance.z + .5;
  for (const x of [W + .45, W + 2.8]) for (const dz of [-1.4, 1.4]) box(.12, 1.9, .12, '#2f363d', x, .95, z + dz);
  for (const dz of [-1.4, 0, 1.4]) box(2.6, .08, .08, '#2f363d', W + 1.6, 1.92, z + dz);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.6, .04, 3), std('#bfe3ee', { transparent: true, opacity: .28, roughness: .05, depthWrite: false }));
  canopy.position.set(W + 1.6, 1.98, z); canopy.userData.outside = true; world.add(canopy);
  // Awnings along the front windows.
  for (const x of [2.5, 7.5, 15]) {
    box(3.2, .05, .55, '#3d5560', x, .62, D + .32);
    for (const dx of [-1.5, 1.5]) box(.05, .62, .05, '#2f363d', x + dx, .31, D + .55);
  }
  // Utility units behind the workfloor, street trees, lamps and benches.
  for (const x of [20.5, 22.5, 24.5]) prop('Aircon_01', x, -1.2, 1.3);
  for (const [x, tz] of [[-1.5, D + 2.5], [11, D + 4], [W + 2.5, D + 3], [W + 2, 15]]) prop('Tree_Round_01', x, tz, 2.2);
  for (const [x, lz] of [[-1.2, 12], [9.8, D + 1.6], [13.2, D + 1.6], [W + 3.8, entrance.z + 2.8]]) prop('LampPost_01', x, lz, .8);
  prop('Benchseat_01', W + 2, 17.4, 1.6, 3);
  for (const [colour, geometries] of parts) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), std(colour));
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.outside = true; world.add(mesh);
    for (const geometry of geometries) geometry.dispose();
  }
}
