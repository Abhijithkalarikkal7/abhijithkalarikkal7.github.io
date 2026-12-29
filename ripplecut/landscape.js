// Original preview artwork, rendered at the same size for the demo.
function landscape(canvas) {
  const ctx = canvas.getContext('2d');
  let seed = 544;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sky = ctx.createLinearGradient(0, 0, 0, 630);
  ['#524b8a', '#b8719a', '#fc947b', '#ffca88', '#ffb578'].forEach((c, i) => sky.addColorStop(i / 4, c));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1600, 900);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = 'rgba(255,236,215,' + random() * 0.7 + ')';
    ctx.fillRect(random() * 1600, random() * 260, 2, 2);
  }
  const glow = ctx.createRadialGradient(1120, 345, 100, 1120, 345, 460);
  glow.addColorStop(0, '#ffbf70bb');
  glow.addColorStop(1, '#ff7a5600');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1600, 900);
  ctx.fillStyle = '#fff1be';
  ctx.beginPath();
  ctx.arc(1120, 345, 121, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 60; i++) {
    const x = random() * 1600,
      y = 150 + random() * 310;
    ctx.fillStyle = 'rgba(255,195,155,' + random() * 0.3 + ')';
    ctx.beginPath();
    ctx.ellipse(x, y, random() * 190, random() * 4, -0.025, 0, Math.PI * 2);
    ctx.fill();
  }
  function pine(x, y, h) {
    ctx.beginPath();
    ctx.moveTo(x, y - h);
    for (const side of [1, -1]) {
      ctx.moveTo(x, y - h);
      for (let i = 1; i <= 12; i++) {
        const w = side * h * i * (0.009 + random() * 0.01);
        ctx.lineTo(x + w, y - h + (i * h) / 12);
        ctx.lineTo(x + w * 0.35, y - h + ((i - 0.9) * h) / 12);
      }
      ctx.lineTo(x, y + 5);
      ctx.closePath();
    }
    ctx.fill();
  }
  function ridge(points, color, rough, trees) {
    ctx.fillStyle = color;
    const heights = [];
    let drift = 0;
    for (let x = 0; x < 1600; x++) {
      const u = (x * (points.length - 1)) / 1600;
      const a = Math.floor(u);
      drift = drift * 0.96 + (random() - 0.5) * rough;
      heights.push(
        points[a] +
          (points[a + 1] - points[a]) * (u - a) +
          drift +
          Math.sin(x / 23) * 5 +
          Math.sin(x / 8) * 2,
      );
    }
    ctx.beginPath();
    ctx.moveTo(0, 900);
    heights.forEach((y, x) => ctx.lineTo(x, y));
    ctx.lineTo(1600, 900);
    ctx.fill();
    if (trees)
      heights.forEach((y, x) => {
        if (random() < 0.39) pine(x, y + 6, 8 + random() ** 3 * trees);
      });
  }
  ridge(
    [300, 360, 330, 402, 379, 425, 384, 442, 399, 350, 432, 465, 414, 453, 397, 356, 320],
    '#e78778',
    4,
    0,
  );
  ridge(
    [400, 420, 390, 465, 445, 485, 456, 508, 478, 424, 474, 496, 480, 420, 395, 370, 290],
    '#c86369',
    4,
    0,
  );
  ridge(
    [290, 368, 420, 486, 453, 493, 554, 521, 510, 535, 569, 546, 508, 475, 448, 445, 403],
    '#9f5268',
    3,
    9,
  );
  ridge(
    [380, 460, 500, 550, 532, 578, 611, 630, 611, 585, 618, 627, 581, 556, 523, 460, 437],
    '#70405e',
    2,
    16,
  );
  ridge(
    [449, 510, 555, 612, 663, 704, 655, 637, 678, 699, 678, 635, 606, 578, 522, 490, 425],
    '#473054',
    2,
    36,
  );
  ridge(
    [500, 588, 658, 685, 732, 766, 779, 742, 757, 798, 787, 739, 698, 666, 593, 537, 465],
    '#272340',
    2,
    65,
  );
  ridge(
    [607, 685, 732, 787, 827, 884, 917, 890, 841, 843, 862, 851, 793, 757, 711, 634, 580],
    '#14172b',
    2,
    145,
  );
  for (let i = 0; i < 36; i++) pine(1600 - random() * 240, 730, 90 + random() * 260);
  for (const [x, y, w] of [
    [1310, 204, 17],
    [1370, 162, 11],
    [1410, 200, 8],
    [1280, 243, 9],
    [1460, 182, 6],
  ]) {
    ctx.fillStyle = '#442846';
    ctx.beginPath();
    ctx.moveTo(x - w, y - w * 0.34);
    ctx.quadraticCurveTo(x - w * 0.2, y - w * 0.35, x, y);
    ctx.quadraticCurveTo(x + w * 0.4, y - w * 0.5, x + w, y - w * 0.6);
    ctx.lineTo(x, y + w * 0.25);
    ctx.fill();
  }
  const image = ctx.getImageData(0, 0, 1600, 900);
  for (let i = 0; i < image.data.length; i += 4) {
    const noise = (random() - 0.5) * 14;
    for (let k = 0; k < 3; k++) image.data[i + k] += noise;
  }
  ctx.putImageData(image, 0, 0);
}
landscape(document.getElementById('art'));
