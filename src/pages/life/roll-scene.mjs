import { DiceRoller } from 'open-dice-dnd';
import { CanvasTexture, CylinderGeometry, Mesh, MeshStandardMaterial } from 'three';

function coinFace(label, theme) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = theme.face;
  ctx.fillRect(0, 0, 256, 256);
  ctx.translate(128, 128);
  ctx.strokeStyle = ctx.fillStyle = theme.text;
  ctx.lineWidth = 3;
  for (const radius of [100, 112]) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  if (label === 'Heads') {
    ctx.moveTo(-44, 9);
    ctx.lineTo(-54, -44);
    ctx.lineTo(-23, -25);
    ctx.lineTo(0, -55);
    ctx.lineTo(23, -25);
    ctx.lineTo(54, -44);
    ctx.lineTo(44, 9);
    ctx.closePath();
    ctx.moveTo(-43, 19);
    ctx.lineTo(43, 19);
  } else {
    for (const direction of [-1, 1]) {
      ctx.moveTo(-42 * direction, 16);
      ctx.lineTo(37 * direction, -52);
      ctx.moveTo(-45 * direction, -1);
      ctx.lineTo(-27 * direction, 19);
    }
  }
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.font = 'bold 29px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label.toUpperCase(), 0, 62);
  return new CanvasTexture(canvas);
}

// Use the dice roller's table, camera and lighting for the coin as well.
function tossCoin(roller, value, theme) {
  const faces = ['Heads', 'Tails'].map((label) => coinFace(label, theme));
  const materials = [
    new MeshStandardMaterial({ color: theme.body, roughness: 0.38, metalness: 0.25 }),
    ...faces.map((map) => new MeshStandardMaterial({ map, roughness: 0.58 })),
  ];
  const coin = new Mesh(new CylinderGeometry(1.4, 1.4, 0.23, 64), materials);
  coin.castShadow = true;
  roller.scene.add(coin);
  let frame;
  const angle = Math.PI * (value === 1 ? 8 : 9);
  const upright = ((value === 1 ? 1 : -1) * Math.PI) / 2;
  const finished = new Promise((resolve) => {
    const start = performance.now();
    const draw = (now) => {
      const t = Math.max(0, Math.min(1, (now - start) / 1450));
      const travel = 1 - (1 - t) ** 2;
      const air = Math.sin(Math.PI * t) * (1 - t);
      coin.position.set(-2.2 * (1 - travel), 0.14 + 4.2 * air, 2.4 * (1 - travel) - 0.5);
      coin.scale.setScalar(1 + 0.55 * air);
      coin.rotation.set(angle * travel, 2.2 * (1 - travel) + upright * travel, 0, 'YXZ');
      roller.renderer.render(roller.scene, roller.camera);
      if (t < 1) frame = requestAnimationFrame(draw);
      else resolve();
    };
    frame = requestAnimationFrame(draw);
  });
  return {
    finished,
    destroy() {
      cancelAnimationFrame(frame);
      roller.scene.remove(coin);
      coin.geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of faces) texture.dispose();
    },
  };
}

export function createLifeRollScene(container, { sides, value, theme }) {
  const roller = new DiceRoller({
    container,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
  });
  roller.directionalLight.position.set(2, 16, 5);
  roller.directionalLight.shadow.mapSize.set(1024, 1024);
  let coin;
  const destroy = () => {
    coin?.destroy();
    roller.destroy();
    roller.floor.geometry.dispose();
    roller.floor.material.dispose();
    roller.directionalLight.shadow.dispose();
    roller.renderer.forceContextLoss();
  };
  try {
    if (sides === 2) {
      roller.floor.material.opacity = 0.26;
      coin = tossCoin(roller, value, theme);
      return { finished: coin.finished, destroy };
    }
    const finished = roller.roll([
      {
        dice: `d${sides}`,
        rolled: value,
        // Classic dice multiply the entire face texture by this tint, including its text.
        diceColor: 0xffffff,
        backgroundColor: theme.face,
        textColor: theme.text,
      },
    ]);
    roller.floor.material.opacity = 0.26;
    return { finished, destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}
