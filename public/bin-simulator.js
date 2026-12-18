import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const byId = (id) => document.getElementById(id);
const modal = byId('binSimModal');
const stage = byId('binSimStage');
const openButton = byId('binDemoOpen');
const closeButton = byId('binSimClose');
const statusNode = byId('binSimStatus');
const loadingNode = byId('binSimLoading');
const countNode = byId('binSimCount');
const resetButton = byId('binSimReset');
const itemButtons = [...document.querySelectorAll('[data-bin-item]')];

if (modal && stage && openButton && closeButton && statusNode) {
  let renderer = null;
  let scene = null;
  let camera = null;
  let controls = null;
  let binModel = null;
  let doorPivot = null;
  let frameId = 0;
  let loadingPromise = null;
  let loaded = false;
  let open = false;
  let busy = false;
  let activeDrop = null;
  const depositedItems = [];
  let resizeObserver = null;

  const copy = {
    ar: {
      ready: 'اختر قطعة لتجربة إدخالها.',
      loading: 'جارٍ تحميل الحاوية ثلاثية الأبعاد…',
      failed: 'تعذر تحميل مجسم الحاوية. حدّث الصفحة وحاول مرة أخرى.',
      phone: 'الهاتف القديم يدخل إلى الحاوية…',
      battery: 'البطارية تدخل إلى الحاوية…',
      charger: 'الشاحن يدخل إلى الحاوية…',
      earbuds: 'السماعة تدخل إلى الحاوية…',
      done: 'تم إدخال القطعة في حجرة المخلفات الإلكترونية. هذه محاكاة فقط.',
      reset: 'تم إفراغ الحاوية. اختر قطعة جديدة.',
      count: 'قطع داخل الحاوية',
      camera: 'اسحب المجسم لتدويره، واستخدم التكبير لرؤية التفاصيل.'
    },
    en: {
      ready: 'Choose an item to try the drop.',
      loading: 'Loading the 3D container…',
      failed: 'The container model could not be loaded. Refresh and try again.',
      phone: 'Dropping the old phone into the container…',
      battery: 'Dropping the battery into the container…',
      charger: 'Dropping the charger into the container…',
      earbuds: 'Dropping the earbuds into the container…',
      done: 'The item is inside the electronic-waste compartment. This is only a simulation.',
      reset: 'The container is empty. Choose another item.',
      count: 'items inside',
      camera: 'Drag to rotate the model and zoom to inspect the details.'
    }
  };

  const language = () => document.documentElement.lang === 'en' ? 'en' : 'ar';
  const say = (key) => { statusNode.textContent = copy[language()][key] || ''; };
  const setItemsDisabled = (value) => {
    itemButtons.forEach((button) => { button.disabled = value || depositedItems.length >= 12; });
    resetButton.disabled = value || depositedItems.length === 0;
  };
  const updateCount = () => {
    countNode.textContent = String(depositedItems.length);
    resetButton.disabled = busy || depositedItems.length === 0;
  };

  function createRenderer() {
    if (renderer) return;
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D VERDIX smart-bin simulation');
    stage.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
    camera.position.set(2.55, 1.75, 2.55);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 1.65;
    controls.maxDistance = 5.4;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, 0.66, 0);
    controls.update();

    scene.add(new THREE.HemisphereLight(0xffffff, 0x8baeb0, 2.15));
    const keyLight = new THREE.DirectionalLight(0xffffff, 3.0);
    keyLight.position.set(3.7, 5.4, 4.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x74e1d0, 1.2);
    fillLight.position.set(-4, 2.4, -2.7);
    scene.add(fillLight);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(1.35, 64),
      new THREE.MeshBasicMaterial({ color: 0xdcefeb, transparent: true, opacity: 0.52 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.012;
    scene.add(floor);

    resizeRenderer();
    resizeObserver = new ResizeObserver(resizeRenderer);
    resizeObserver.observe(stage);
  }

  function resizeRenderer() {
    if (!renderer || !camera) return;
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function loadModel() {
    if (loadingPromise) return loadingPromise;
    loadingPromise = new Promise((resolve, reject) => {
      const loader = new GLTFLoader();
      loader.load(
        '/assets/Carousel_Bin_Concept.glb',
        (gltf) => {
          binModel = gltf.scene;
          binModel.traverse((object) => {
            if (object.isMesh) {
              object.castShadow = true;
              object.receiveShadow = true;
              if (object.material) {
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                materials.forEach((material) => {
                  material.side = THREE.DoubleSide;
                  material.needsUpdate = true;
                });
              }
            }
          });
          scene.add(binModel);
          binModel.updateMatrixWorld(true);
          configureInputDoor();
          loaded = true;
          loadingNode.hidden = true;
          setItemsDisabled(false);
          say('ready');
          resolve();
        },
        undefined,
        (error) => {
          console.error('VERDIX 3D bin load failed', error);
          loadingNode.textContent = copy[language()].failed;
          say('failed');
          reject(error);
        }
      );
    }).catch(() => { loadingPromise = null; });
    return loadingPromise;
  }

  function configureInputDoor() {
    if (!binModel) return;
    const door = binModel.getObjectByName('Trap_Door_HINGED-1');
    if (!door || doorPivot) return;

    // The supplied GLB uses Y-up coordinates. The hatch plate spans Z=0.105..0.248
    // at Y≈0.713; its hinge axis runs along X at the lower-Z edge.
    // Re-parent it to that pivot while preserving the world transform.
    const pivot = new THREE.Group();
    pivot.name = 'VERDIX_Demo_Input_Hinge';
    pivot.position.set(0, 0.713, 0.105);
    binModel.add(pivot);
    pivot.attach(door);
    doorPivot = pivot;
  }

  function material(color, roughness = 0.38, metalness = 0.08) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  }

  function addMesh(group, geometry, mat, position) {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(position[0], position[1], position[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function createElectronicItem(type) {
    const group = new THREE.Group();
    const casing = material(0x26394a, 0.32, 0.34);
    const glass = material(0x172b41, 0.17, 0.08);
    const silver = material(0xc2d3d6, 0.24, 0.72);
    const white = material(0xe5eceb, 0.36, 0.08);
    const accent = material(0x00a995, 0.26, 0.18);

    if (type === 'phone') {
      addMesh(group, new THREE.BoxGeometry(0.058, 0.010, 0.112), casing, [0, 0, 0]);
      addMesh(group, new THREE.BoxGeometry(0.051, 0.0018, 0.097), glass, [0, 0.006, 0]);
      addMesh(group, new THREE.SphereGeometry(0.003, 10, 8), silver, [0, 0.0074, -0.047]);
      addMesh(group, new THREE.BoxGeometry(0.013, 0.0012, 0.0018), accent, [0, 0.0074, 0.046]);
    } else if (type === 'battery') {
      addMesh(group, new THREE.CylinderGeometry(0.019, 0.019, 0.072, 18), silver, [0, 0, 0]);
      addMesh(group, new THREE.CylinderGeometry(0.008, 0.008, 0.006, 14), accent, [0, 0.039, 0]);
      addMesh(group, new THREE.CylinderGeometry(0.011, 0.011, 0.002, 14), casing, [0, -0.037, 0]);
    } else if (type === 'charger') {
      addMesh(group, new THREE.BoxGeometry(0.052, 0.047, 0.047), white, [0, 0, 0]);
      addMesh(group, new THREE.BoxGeometry(0.024, 0.002, 0.003), accent, [0, 0.0245, 0]);
      addMesh(group, new THREE.CylinderGeometry(0.003, 0.003, 0.019, 10), silver, [-0.012, 0.034, -0.008]);
      addMesh(group, new THREE.CylinderGeometry(0.003, 0.003, 0.019, 10), silver, [0.012, 0.034, -0.008]);
    } else {
      const budA = addMesh(group, new THREE.SphereGeometry(0.014, 16, 12), white, [-0.022, 0.005, 0]);
      budA.scale.set(1, 1.25, 0.82);
      const budB = addMesh(group, new THREE.SphereGeometry(0.014, 16, 12), white, [0.022, 0.005, 0]);
      budB.scale.set(1, 1.25, 0.82);
      addMesh(group, new THREE.CylinderGeometry(0.004, 0.004, 0.034, 10), silver, [-0.022, -0.017, 0]);
      addMesh(group, new THREE.CylinderGeometry(0.004, 0.004, 0.034, 10), silver, [0.022, -0.017, 0]);
      const cord = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.022, -0.034, 0),
        new THREE.Vector3(-0.01, -0.045, 0.015),
        new THREE.Vector3(0.01, -0.045, 0.015),
        new THREE.Vector3(0.022, -0.034, 0)
      ]);
      const wire = new THREE.Mesh(new THREE.TubeGeometry(cord, 16, 0.0022, 6, false), casing);
      wire.castShadow = true;
      group.add(wire);
    }

    group.userData.kind = type;
    return group;
  }

  function animateDrop(type) {
    if (!loaded || busy || depositedItems.length >= 12) return;
    busy = true;
    setItemsDisabled(true);
    const item = createElectronicItem(type);
    item.position.set(0, 1.14, 0.22);
    item.rotation.set(0.15, Math.random() * 0.4, 0.25);
    scene.add(item);

    // All demo electronics are routed visually to the model's mixed/e-waste bay.
    const stack = depositedItems.length;
    const target = new THREE.Vector3(
      -0.17 + ((stack % 3) - 1) * 0.035,
      0.155 + Math.floor(stack / 3) * 0.036,
      0.015 + ((stack % 2) ? 0.045 : -0.045)
    );
    const route = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.14, 0.22),
      new THREE.Vector3(0, 0.98, 0.22),
      new THREE.Vector3(0, 0.79, 0.18),
      new THREE.Vector3(-0.08, 0.55, 0.10),
      target
    ]);
    activeDrop = {
      type,
      item,
      route,
      start: performance.now(),
      duration: 2350,
      target,
      startRotation: item.rotation.clone(),
      completed: false
    };
    if (doorPivot) doorPivot.rotation.set(0, 0, 0);
    say(type);
  }

  function ease(value) {
    const t = THREE.MathUtils.clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function updateDrop(now) {
    if (!activeDrop) return;
    const drop = activeDrop;
    const progress = THREE.MathUtils.clamp((now - drop.start) / drop.duration, 0, 1);
    const openDoor = ease(progress / 0.20);
    const closeDoor = ease((progress - 0.72) / 0.20);
    if (doorPivot) doorPivot.rotation.x = 0.88 * openDoor * (1 - closeDoor);

    const fallProgress = ease(progress);
    drop.item.position.copy(drop.route.getPoint(fallProgress));
    drop.item.rotation.set(
      drop.startRotation.x + progress * 3.8,
      drop.startRotation.y + progress * 2.1,
      drop.startRotation.z + progress * 2.7
    );

    if (progress >= 1 && !drop.completed) {
      drop.completed = true;
      drop.item.position.copy(drop.target);
      drop.item.rotation.set(0.12, (depositedItems.length % 4) * 0.42, 0.18);
      depositedItems.push(drop.item);
      activeDrop = null;
      busy = false;
      updateCount();
      setItemsDisabled(false);
      say('done');
    }
  }

  function animate() {
    if (!open || !renderer || !scene || !camera) return;
    frameId = requestAnimationFrame(animate);
    updateDrop(performance.now());
    controls?.update();
    renderer.render(scene, camera);
  }

  async function openDemo() {
    if (open) return;
    open = true;
    modal.hidden = false;
    document.body.classList.add('bin-sim-open');
    loadingNode.hidden = loaded;
    loadingNode.textContent = copy[language()].loading;
    say(loaded ? 'ready' : 'loading');
    try {
      createRenderer();
      resizeRenderer();
    } catch (error) {
      console.error('VERDIX 3D renderer could not start', error);
      loadingNode.hidden = false;
      loadingNode.textContent = copy[language()].failed;
      say('failed');
      setItemsDisabled(true);
      return;
    }
    if (!loaded) {
      setItemsDisabled(true);
      await loadModel();
    }
    resizeRenderer();
    if (loaded) {
      setItemsDisabled(busy);
      say('ready');
    }
    if (!frameId) animate();
    closeButton.focus();
  }

  function closeDemo() {
    open = false;
    modal.hidden = true;
    document.body.classList.remove('bin-sim-open');
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    openButton.focus();
  }

  function emptyBin() {
    if (busy) return;
    depositedItems.forEach((item) => {
      scene.remove(item);
      item.traverse((object) => {
        if (object.isMesh) {
          object.geometry?.dispose();
          if (Array.isArray(object.material)) object.material.forEach((mat) => mat.dispose());
          else object.material?.dispose();
        }
      });
    });
    depositedItems.length = 0;
    if (doorPivot) doorPivot.rotation.set(0, 0, 0);
    updateCount();
    say('reset');
  }

  openButton.addEventListener('click', openDemo);
  closeButton.addEventListener('click', closeDemo);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeDemo();
  });
  resetButton.addEventListener('click', emptyBin);
  itemButtons.forEach((button) => {
    button.addEventListener('click', () => animateDrop(button.dataset.binItem));
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && open) closeDemo();
  });
  window.addEventListener('resize', resizeRenderer);
  window.addEventListener('pagehide', () => {
    if (resizeObserver) resizeObserver.disconnect();
    if (controls) controls.dispose();
    if (renderer) renderer.dispose();
  });
  setItemsDisabled(true);
  say('ready');
}
