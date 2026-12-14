(() => {
  const execution = document.querySelector('.flow-execution');
  const engines = execution.querySelector('.flow-engines');
  const branchNotes = document.querySelectorAll('.training-entry-note[data-branch]');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const interval = 5000;
  const particleCanvases = new Set();
  let pointerInside = false;
  let timer;

  function addParticle(wire, duration, delay) {
    const svg = wire.ownerSVGElement;
    const particle = document.createElementNS(svg.namespaceURI, 'circle');
    const motion = document.createElementNS(svg.namespaceURI, 'animateMotion');
    const fade = document.createElementNS(svg.namespaceURI, 'animate');
    particle.classList.add('flow-particle');
    particle.setAttribute('r', '.75');
    if (wire.classList.contains('wire-fsdp')) particle.dataset.branch = 'fsdp';
    if (wire.classList.contains('wire-mind')) particle.dataset.branch = 'mind';

    for (const animation of [motion, fade]) {
      animation.setAttribute('dur', `${duration}s`);
      animation.setAttribute('begin', `${-delay}s`);
      animation.setAttribute('repeatCount', 'indefinite');
    }
    motion.setAttribute('path', wire.getAttribute('d'));
    motion.setAttribute('calcMode', 'paced');
    fade.setAttribute('attributeName', 'opacity');
    fade.setAttribute('values', '0; 1; 1; 0');
    fade.setAttribute('keyTimes', '0; .12; .87; 1');

    particle.append(motion, fade);
    svg.append(particle);
    particleCanvases.add(svg);
  }

  document.querySelectorAll('.flow-return .wire').forEach(wire => {
    const duration = wire.closest('.flow-return-rsi') ? 5.4 : 4.4;
    addParticle(wire, duration, duration * .18);
    addParticle(wire, duration, duration * .68);
  });
  execution.querySelectorAll('.flow-fork .wire').forEach(wire => addParticle(wire, 1.9, .35));
  execution.querySelectorAll('.flow-merge .wire').forEach(wire => addParticle(wire, 1.9, 1.2));

  function scheduleRotation() {
    clearTimeout(timer);
    if (reducedMotion.matches || document.hidden || pointerInside || engines.contains(document.activeElement)) return;

    timer = setTimeout(() => {
      selectBranch(execution.dataset.activeBranch === 'fsdp' ? 'mind' : 'fsdp');
    }, interval);
  }

  function selectBranch(branch) {
    execution.dataset.activeBranch = branch;
    branchNotes.forEach(note => note.setAttribute('aria-pressed', String(note.dataset.branch === branch)));
    scheduleRotation();
  }

  function syncMotion() {
    particleCanvases.forEach(svg => {
      if (reducedMotion.matches || document.hidden) svg.pauseAnimations();
      else svg.unpauseAnimations();
    });
    scheduleRotation();
  }

  engines.querySelectorAll('[data-branch]').forEach(card => {
    card.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return;
      pointerInside = true;
      selectBranch(card.dataset.branch);
    });

    card.addEventListener('pointerleave', event => {
      if (event.pointerType === 'touch') return;
      pointerInside = false;
      scheduleRotation();
    });

    card.addEventListener('focusin', () => {
      selectBranch(card.dataset.branch);
    });
  });

  branchNotes.forEach(note => {
    note.addEventListener('click', () => selectBranch(note.dataset.branch));
  });

  engines.addEventListener('focusout', () => queueMicrotask(scheduleRotation));
  document.addEventListener('visibilitychange', syncMotion);
  reducedMotion.addEventListener('change', syncMotion);
  syncMotion();
})();
