// =========================================================================
// CONFIGURATION & DONNÉES INITIALES EXACTES DE L'IMAGE
// =========================================================================
const STORAGE_KEY = 'budget_2027_data_v1';

// Index 0 = Colonne initiale "Fin décembre" (référence M-1)
// Index 1..12 = Janvier à Décembre 2027
const MONTHS = [
  { id: 0, label: 'Fin décembre', short: 'Init Déc.', isInitial: true },
  { id: 1, label: 'Fin janvier', short: 'Janvier', isInitial: false },
  { id: 2, label: 'Fin fevrier', short: 'Février', isInitial: false },
  { id: 3, label: 'Fin mars', short: 'Mars', isInitial: false },
  { id: 4, label: 'Fin avril', short: 'Avril', isInitial: false },
  { id: 5, label: 'Fin Mai', short: 'Mai', isInitial: false },
  { id: 6, label: 'Fin Juin', short: 'Juin', isInitial: false },
  { id: 7, label: 'Fin juillet', short: 'Juillet', isInitial: false },
  { id: 8, label: 'Fin août', short: 'Août', isInitial: false },
  { id: 9, label: 'Fin septembre', short: 'Septembre', isInitial: false },
  { id: 10, label: 'Fin octobre', short: 'Octobre', isInitial: false },
  { id: 11, label: 'Fin novembre', short: 'Novembre', isInitial: false },
  { id: 12, label: 'Fin décembre', short: 'Décembre', isInitial: false }
];

function getDefaultState() {
  return {
    carryOverDecInitial: false,
    autoUpdateCredit: true,
    // Lignes de revenus modifiables (modèle vierge)
    revenus: [
      { id: 'revenu_1', label: 'Revenu principal', values: Array(13).fill(0) },
      { id: 'prime', label: 'Prime annuelle', isSpecialDarkGreen: true, values: Array(13).fill(0) }
    ],
    reliquatInitDec: 0,
    reliquatImprevusInitDec: 0,

    // Lignes de dépenses modifiables (modèle vierge)
    depenses: [
      { id: 'depense_1', label: 'Logement', values: Array(13).fill(0) },
      { id: 'depense_2', label: 'Charges courantes', values: Array(13).fill(0) }
    ],

    // Imprévus & Épargne modifiables
    imprevus: Array(13).fill(0),
    epargne: Array(13).fill(0),

    // Section Crédit & Capital
    creditConsoPaye: Array(13).fill(null),
    ppoCapital: Array(13).fill(0),
    capitalRestantDuOverrides: Array(13).fill(null)
  };
}

let state = loadState();
let viewMode = window.innerWidth < 768 ? 'card' : 'table';
let selectedMonthIdx = 1; // Par défaut "Fin janvier" en vue mobile
let lastEditInfo = null; // Pour proposer d'appliquer aux mois suivants
let syncTimeout = null;

const GH_CONFIG_KEY = 'budget_2027_gh_config';

function getGhConfig() {
  const defaults = {
    repo: 'Therickoh/budget-2027-data',
    branch: 'main',
    path: 'budget-data.json',
    token: '',
    autoSync: true
  };
  try {
    const raw = localStorage.getItem(GH_CONFIG_KEY);
    if (raw) {
      return { ...defaults, ...JSON.parse(raw) };
    }
  } catch (e) {
    console.error('Erreur chargement config GitHub:', e);
  }
  return defaults;
}

function saveGhConfigToStorage(cfg) {
  localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(cfg));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...getDefaultState(), ...parsed };
    }
  } catch (e) {
    console.error('Erreur chargement localStorage:', e);
  }
  return getDefaultState();
}

function saveState(skipAutoSync = false) {
  try {
    state.lastModified = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    const badge = document.getElementById('saveBadge');
    if (badge) {
      badge.textContent = '✓ Sauvegardé';
      badge.classList.add('scale-105');
      setTimeout(() => badge.classList.remove('scale-105'), 200);
    }
    updateSyncStatusUI();
    if (!skipAutoSync) {
      const cfg = getGhConfig();
      if (cfg.autoSync && cfg.repo && cfg.token) {
        clearTimeout(syncTimeout);
        syncTimeout = setTimeout(() => {
          pushToGitHub(true);
        }, 1500);
      }
    }
  } catch (e) {
    console.error('Erreur sauvegarde localStorage:', e);
  }
}

// =========================================================================
// FORMATAGE NUMÉRIQUE FRANÇAIS (Espaces milliers, virgule décimales)
// =========================================================================
function formatNumber(val, forceDecimals = false) {
  if (val === null || val === undefined || isNaN(val)) return '';
  const rounded = Math.round(val * 100) / 100;
  const hasDecimals = forceDecimals || Math.abs(rounded % 1) > 0.001;
  const parts = rounded.toFixed(hasDecimals ? 2 : 0).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return parts.join(',');
}

function parseFrenchNumber(str) {
  if (typeof str === 'number') return str;
  if (!str) return 0;
  const cleaned = String(str).replace(/\s+/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

// =========================================================================
// MOTEUR DE CALCUL EN CASCADE (FIDÈLE À 100% AUX FORMULES DE L'IMAGE)
// =========================================================================
function computeBudget() {
  const calc = {
    totalRevenus: Array(13).fill(0),
    totalDepenses: Array(13).fill(0),
    restant: Array(13).fill(0),
    reliquatM1: Array(13).fill(0),
    reliquatM1Imprevus: Array(13).fill(0),
    cumulEpargne: Array(13).fill(0),
    capitalRestantDu: Array(13).fill(null),
    droit300KDH: Array(13).fill(null),
    dispoSansImprevus: Array(13).fill(null),
    dispoAvecImprevus: Array(13).fill(null)
  };

  for (let m = 0; m < 13; m++) {
    // 1. Total Revenus
    let sumRev = 0;
    for (const r of state.revenus) {
      sumRev += Number(r.values[m] || 0);
    }
    calc.totalRevenus[m] = sumRev;

    // 2. Total Dépenses
    let sumDep = 0;
    for (const d of state.depenses) {
      sumDep += Number(d.values[m] || 0);
    }
    calc.totalDepenses[m] = sumDep;

    // 3. Restant = Total Revenus - Dépenses
    calc.restant[m] = sumRev - sumDep;

    // 4. Reliquat M-1 & Reliquat M-1 avec imprévus
    const epargneM = Number(state.epargne[m] || 0);
    const imprevusM = Number(state.imprevus[m] || 0);

    if (m === 0) {
      // Colonne initiale Fin décembre
      calc.reliquatM1[0] = Number(state.reliquatInitDec || 0);
      calc.reliquatM1Imprevus[0] = Number(state.reliquatImprevusInitDec || 0);
      calc.cumulEpargne[0] = epargneM;
    } else if (m === 1) {
      // Fin janvier
      const baseReliquat = state.carryOverDecInitial ? calc.reliquatM1[0] : 0;
      const baseReliquatImp = state.carryOverDecInitial ? calc.reliquatM1Imprevus[0] : 0;

      calc.reliquatM1[1] = baseReliquat + calc.restant[1] - epargneM;
      calc.reliquatM1Imprevus[1] = baseReliquatImp + calc.restant[1] - epargneM - imprevusM;
      calc.cumulEpargne[1] = epargneM;
    } else {
      // Février à Décembre : cumul en cascade
      calc.reliquatM1[m] = calc.reliquatM1[m - 1] + calc.restant[m] - epargneM;
      calc.reliquatM1Imprevus[m] = calc.reliquatM1Imprevus[m - 1] + calc.restant[m] - epargneM - imprevusM;
      calc.cumulEpargne[m] = calc.cumulEpargne[m - 1] + epargneM;
    }

    // 5. Section Crédit & Montants à disposition (mois 1 à 12)
    if (m >= 1) {
      const creditPaye = Number(state.creditConsoPaye[m] || 0);
      const ppoCap = Number(state.ppoCapital[m] || 0);

      const capRestant = state.capitalRestantDuOverrides[m] !== null
        ? Number(state.capitalRestantDuOverrides[m])
        : (ppoCap - creditPaye);

      calc.capitalRestantDu[m] = capRestant;
      calc.droit300KDH[m] = 300000 - capRestant;

      // Montant à disposition sans imprévus = Droit 300KDH + Reliquat M-1 + Cumul epargne
      calc.dispoSansImprevus[m] = calc.droit300KDH[m] + calc.reliquatM1[m] + calc.cumulEpargne[m];

      // Montant à disposition avec imprévus = Droit 300KDH + Reliquat M-1 avec imprévus + Cumul epargne
      calc.dispoAvecImprevus[m] = calc.droit300KDH[m] + calc.reliquatM1Imprevus[m] + calc.cumulEpargne[m];
    }
  }

  return calc;
}

// =========================================================================
// GESTION DES MODIFICATIONS UTILISATEUR
// =========================================================================
function handleValueChange(category, rowId, monthIdx, rawValue) {
  const val = parseFrenchNumber(rawValue);

  if (category === 'revenus') {
    const row = state.revenus.find(r => r.id === rowId);
    if (row) row.values[monthIdx] = val;
  } else if (category === 'depenses') {
    const row = state.depenses.find(d => d.id === rowId);
    if (row) row.values[monthIdx] = val;
  } else if (category === 'reliquatInitDec') {
    state.reliquatInitDec = val;
  } else if (category === 'reliquatImprevusInitDec') {
    state.reliquatImprevusInitDec = val;
  } else if (category === 'imprevus') {
    state.imprevus[monthIdx] = val;
  } else if (category === 'epargne') {
    state.epargne[monthIdx] = val;
  } else if (category === 'creditConsoPaye') {
    state.creditConsoPaye[monthIdx] = val;
    // Réinitialiser la surcharge manuelle de capital restant dû pour ce mois afin qu'il se recalcule
    state.capitalRestantDuOverrides[monthIdx] = null;
  } else if (category === 'ppoCapital') {
    state.ppoCapital[monthIdx] = val;
    state.capitalRestantDuOverrides[monthIdx] = null;
  } else if (category === 'capitalRestantDu') {
    state.capitalRestantDuOverrides[monthIdx] = val;
  }

  // Proposer d'appliquer aux mois suivants si modification sur un mois 1..11
  if (monthIdx >= 1 && monthIdx < 12 && !['reliquatInitDec', 'reliquatImprevusInitDec'].includes(category)) {
    lastEditInfo = { category, rowId, monthIdx, val };
    showPropagateBanner(category, rowId, monthIdx, val);
  }

  saveState();
  renderAll();
}

function showPropagateBanner(category, rowId, monthIdx, val) {
  const banner = document.getElementById('propagateBanner');
  const text = document.getElementById('propagateText');
  let label = category;
  if (category === 'revenus') label = state.revenus.find(r => r.id === rowId)?.label || 'Revenu';
  if (category === 'depenses') label = state.depenses.find(d => d.id === rowId)?.label || 'Dépense';
  if (category === 'imprevus') label = 'Imprévus Budget 1KDH';
  if (category === 'epargne') label = 'Epargne';
  if (category === 'ppoCapital') label = 'PPO (Capital)';

  text.innerHTML = `Montant de <strong>${label}</strong> modifié à <strong>${formatNumber(val)}</strong> en ${MONTHS[monthIdx].short}. Appliquer de ${MONTHS[monthIdx + 1].short} à Décembre ?`;
  banner.classList.remove('hidden');
}

function dismissPropagateBanner() {
  document.getElementById('propagateBanner').classList.add('hidden');
  lastEditInfo = null;
}

function applyLastEditToFollowing() {
  if (!lastEditInfo) return;
  const { category, rowId, monthIdx, val } = lastEditInfo;

  for (let m = monthIdx + 1; m <= 12; m++) {
    if (category === 'revenus') {
      const row = state.revenus.find(r => r.id === rowId);
      if (row) row.values[m] = val;
    } else if (category === 'depenses') {
      const row = state.depenses.find(d => d.id === rowId);
      if (row) row.values[m] = val;
    } else if (category === 'imprevus') {
      state.imprevus[m] = val;
    } else if (category === 'epargne') {
      state.epargne[m] = val;
    } else if (category === 'ppoCapital') {
      state.ppoCapital[m] = val;
      state.capitalRestantDuOverrides[m] = null;
    } else if (category === 'creditConsoPaye') {
      // Si on propage Crédit à la conso payé, on conserve le pas mensuel de +2 867 DH !
      const step = 2867;
      state.creditConsoPaye[m] = val + (m - monthIdx) * step;
      state.capitalRestantDuOverrides[m] = null;
    }
  }

  dismissPropagateBanner();
  saveState();
  renderAll();
}

function toggleCarryOverDec(checked) {
  state.carryOverDecInitial = checked;
  saveState();
  renderAll();
}

function deleteCustomRow(category, rowId) {
  const list = category === 'revenus' ? state.revenus : state.depenses;
  const row = list.find(r => r.id === rowId);
  if (!row) return;
  if (!row.isCustom && !confirm(`Supprimer l'indicateur « ${row.label} » ?`)) {
    return;
  }
  if (category === 'revenus') {
    state.revenus = state.revenus.filter(r => r.id !== rowId);
  } else if (category === 'depenses') {
    state.depenses = state.depenses.filter(d => d.id !== rowId);
  }
  saveState();
  renderAll();
}

function renameRow(category, rowId, newLabel) {
  const trimmed = (newLabel || '').trim();
  if (!trimmed) {
    renderAll();
    return;
  }
  const list = category === 'revenus' ? state.revenus : state.depenses;
  const row = list.find(r => r.id === rowId);
  if (row && row.label !== trimmed) {
    row.label = trimmed;
    saveState();
    renderAll();
  }
}

// =========================================================================
// RENDU DE LA VUE TABLEAU COMPLET (STYLE EXCEL FIDÈLE)
// =========================================================================
function renderTable(calc) {
  const table = document.getElementById('budgetTable');
  let html = '';

  // EN-TÊTE DU TABLEAU
  html += `<thead><tr class="bg-[#1b365d] text-white font-semibold">`;
  // Colonne 0 : Fin décembre initial
  html += `<th class="sticky-header bg-[#1b365d] px-2.5 py-2.5 min-w-[105px] border-r border-slate-600 text-center">Fin décembre</th>`;
  // Colonne 1 : Budget 2027 (Sticky Left + Top)
  html += `<th class="sticky-corner bg-[#1b365d] px-3 py-2.5 min-w-[185px] sm:min-w-[215px] border-r border-slate-500 text-center font-bold tracking-wide">Budget 2027</th>`;
  // Colonnes Janvier -> Décembre
  for (let m = 1; m <= 12; m++) {
    html += `<th class="sticky-header bg-[#1b365d] px-2.5 py-2.5 min-w-[105px] border-r border-slate-700 text-center">${MONTHS[m].label}</th>`;
  }
  html += `</tr></thead><tbody>`;

  // Helper pour construire une ligne de données
  const buildRow = ({
    label,
    rowBg = 'bg-slate-200/70',
    labelBg = 'bg-slate-200',
    textColor = 'text-slate-900',
    fontWeight = 'font-normal',
    borderClass = 'border-b border-slate-300',
    isCustom = false,
    customCategory = '',
    customId = '',
    renderCell
  }) => {
    let tr = `<tr class="${rowBg} ${textColor} ${fontWeight} ${borderClass} hover:brightness-[0.98] transition-colors">`;
    // Cellule colonne 0 (Init Décembre)
    tr += `<td class="px-1.5 py-1 border-r border-slate-300/80 text-center tabular-nums">${renderCell(0)}</td>`;
    // Cellule libellé figée
    const isEditableRow = customCategory === 'revenus' || customCategory === 'depenses';
    tr += `<td class="sticky-col-label ${labelBg} ${textColor} px-2 py-1 border-r border-slate-300 text-center font-medium relative group">
      ${isEditableRow
        ? `<input type="text" value="${escapeHtml(label)}" onchange="renameRow('${customCategory}', '${customId}', this.value)" title="Cliquez pour renommer cet indicateur" class="label-input ${textColor}">`
        : `<span>${label}</span>`}
      ${isEditableRow ? `<button onclick="deleteCustomRow('${customCategory}', '${customId}')" title="Supprimer cette ligne" class="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute right-1 top-1/2 -translate-y-1/2 text-rose-500 hover:text-rose-700 font-bold text-xs px-1 transition-opacity">✕</button>` : ''}
    </td>`;
    // Cellules mois 1 à 12
    for (let m = 1; m <= 12; m++) {
      tr += `<td class="px-1.5 py-1 border-r border-slate-300/60 text-center tabular-nums">${renderCell(m)}</td>`;
    }
    tr += `</tr>`;
    return tr;
  };

  // --- 1. LIGNES REVENUS ---
  state.revenus.forEach(rev => {
    const isPrime = rev.isSpecialDarkGreen;
    html += buildRow({
      label: rev.label,
      rowBg: isPrime ? 'bg-[#1a3c28]' : 'bg-[#d9d9d9]',
      labelBg: isPrime ? 'bg-[#1a3c28]' : 'bg-[#d9d9d9]',
      textColor: isPrime ? 'text-white' : 'text-slate-900',
      fontWeight: isPrime ? 'font-semibold' : 'font-normal',
      isCustom: rev.isCustom,
      customCategory: 'revenus',
      customId: rev.id,
      renderCell: (m) => {
        // Sur l'image, Prime annuelle a un trou blanc en mai/juin ou valeur 0 ; on permet la saisie partout proprement
        const val = rev.values[m];
        const displayVal = (isPrime && val === 0) ? '' : formatNumber(val);
        return `<input type="text" inputmode="decimal"
          value="${displayVal}"
          placeholder="${isPrime ? '0' : ''}"
          onchange="handleValueChange('revenus', '${rev.id}', ${m}, this.value)"
          onfocus="this.select()"
          class="cell-input ${isPrime ? 'text-white placeholder-emerald-200/40' : 'text-slate-900'}">`;
      }
    });
  });

  // TOTAL REVENUS (Calculé)
  html += buildRow({
    label: 'total',
    rowBg: 'bg-[#a9d08e]',
    labelBg: 'bg-[#a9d08e]',
    textColor: 'text-slate-950',
    fontWeight: 'font-bold',
    borderClass: 'border-b-2 border-slate-400',
    renderCell: (m) => `<span title="Calculé automatiquement : Somme des revenus">${formatNumber(calc.totalRevenus[m])}</span>`
  });

  // Séparateur visuel léger comme sur Excel
  html += `<tr class="h-3 bg-slate-100"><td colspan="14"></td></tr>`;

  // --- 2. RELIQUATS M-1 ---
  html += buildRow({
    label: 'Reliquat M-1',
    rowBg: 'bg-[#0f2942]',
    labelBg: 'bg-[#0f2942]',
    textColor: 'text-white',
    fontWeight: 'font-bold',
    borderClass: 'border-b border-slate-700',
    renderCell: (m) => {
      if (m === 0) {
        return `<input type="text" inputmode="decimal"
          value="${formatNumber(state.reliquatInitDec, true)}"
          onchange="handleValueChange('reliquatInitDec', null, 0, this.value)"
          onfocus="this.select()"
          class="cell-input text-white font-bold">`;
      }
      return `<span title="Reliquat cumulé sans imprévus">${formatNumber(calc.reliquatM1[m], true)}</span>`;
    }
  });

  html += buildRow({
    label: 'Reliquat M-1 avec imprevus',
    rowBg: 'bg-[#0f2942]',
    labelBg: 'bg-[#0f2942]',
    textColor: 'text-white',
    fontWeight: 'font-bold',
    borderClass: 'border-b border-slate-500',
    renderCell: (m) => {
      if (m === 0) {
        return `<input type="text" inputmode="decimal"
          value="${formatNumber(state.reliquatImprevusInitDec, true)}"
          onchange="handleValueChange('reliquatImprevusInitDec', null, 0, this.value)"
          onfocus="this.select()"
          class="cell-input text-white font-bold">`;
      }
      return `<span title="Reliquat cumulé après déduction des imprévus">${formatNumber(calc.reliquatM1Imprevus[m], true)}</span>`;
    }
  });

  // --- 3. LIGNES DÉPENSES ---
  state.depenses.forEach((dep, idx) => {
    const isEven = idx % 2 === 0;
    html += buildRow({
      label: dep.label,
      rowBg: isEven ? 'bg-[#d9d9d9]' : 'bg-[#e6e6e6]',
      labelBg: isEven ? 'bg-[#d9d9d9]' : 'bg-[#e6e6e6]',
      textColor: 'text-slate-900',
      isCustom: dep.isCustom,
      customCategory: 'depenses',
      customId: dep.id,
      renderCell: (m) => `<input type="text" inputmode="decimal"
        value="${formatNumber(dep.values[m])}"
        onchange="handleValueChange('depenses', '${dep.id}', ${m}, this.value)"
        onfocus="this.select()"
        class="cell-input text-slate-900">`
    });
  });

  // TOTAL DEPENSES (Calculé)
  html += buildRow({
    label: 'Depenses',
    rowBg: 'bg-[#cccccc]',
    labelBg: 'bg-[#cccccc]',
    textColor: 'text-slate-950',
    fontWeight: 'font-bold',
    borderClass: 'border-t border-slate-400 border-b border-slate-400',
    renderCell: (m) => `<span title="Total des dépenses du mois">${formatNumber(calc.totalDepenses[m], true)}</span>`
  });

  // --- 4. SOLDE RESTANT, IMPRÉVUS & ÉPARGNE ---
  html += buildRow({
    label: 'Restant',
    rowBg: 'bg-[#2e8b57]',
    labelBg: 'bg-[#2e8b57]',
    textColor: 'text-slate-950',
    fontWeight: 'font-bold',
    borderClass: 'border-b border-slate-700',
    renderCell: (m) => {
      const val = calc.restant[m];
      const colorCls = val < 0 ? 'text-rose-200 bg-rose-900/60 px-1.5 py-0.5 rounded' : 'text-slate-950';
      return `<span class="${colorCls}" title="Total Revenus - Dépenses">${formatNumber(val, true)}</span>`;
    }
  });

  html += buildRow({
    label: 'Imprévus Budget 1KDH',
    rowBg: 'bg-[#9c0006]',
    labelBg: 'bg-[#9c0006]',
    textColor: 'text-white',
    fontWeight: 'font-bold',
    borderClass: 'border-b border-slate-800',
    renderCell: (m) => `<input type="text" inputmode="decimal"
      value="${formatNumber(state.imprevus[m])}"
      onchange="handleValueChange('imprevus', null, ${m}, this.value)"
      onfocus="this.select()"
      class="cell-input text-white font-bold">`
  });

  html += buildRow({
    label: 'Epargne',
    rowBg: 'bg-[#548235]',
    labelBg: 'bg-[#548235]',
    textColor: 'text-slate-950',
    fontWeight: 'font-bold',
    borderClass: 'border-b border-slate-700',
    renderCell: (m) => `<input type="text" inputmode="decimal"
      value="${formatNumber(state.epargne[m])}"
      onchange="handleValueChange('epargne', null, ${m}, this.value)"
      onfocus="this.select()"
      class="cell-input text-slate-950 font-bold">`
  });

  html += buildRow({
    label: 'Cumul epargne',
    rowBg: 'bg-[#92d050]',
    labelBg: 'bg-[#92d050]',
    textColor: 'text-slate-950',
    fontWeight: 'font-bold',
    borderClass: 'border-b-2 border-slate-700',
    renderCell: (m) => `<span title="Cumul progressif de l'épargne">${formatNumber(calc.cumulEpargne[m])}</span>`
  });

  // Séparateur avant la section Crédit
  html += `<tr class="h-4 bg-slate-100"><td colspan="14"></td></tr>`;

  // --- 5. SECTION CRÉDIT & CAPITAL ---
  html += buildRow({
    label: 'Crédit à la conso payé',
    rowBg: 'bg-slate-100',
    labelBg: 'bg-slate-100',
    textColor: 'text-slate-900',
    fontWeight: 'font-semibold',
    borderClass: 'border-b border-slate-200',
    renderCell: (m) => {
      if (m === 0) return '';
      return `<input type="text" inputmode="decimal"
        value="${formatNumber(state.creditConsoPaye[m])}"
        onchange="handleValueChange('creditConsoPaye', null, ${m}, this.value)"
        onfocus="this.select()"
        class="cell-input text-slate-900 font-semibold">`;
    }
  });

  html += buildRow({
    label: 'PPO',
    rowBg: 'bg-[#d9d9d9]',
    labelBg: 'bg-[#d9d9d9]',
    textColor: 'text-slate-900',
    fontWeight: 'font-semibold',
    borderClass: 'border-b border-slate-300',
    renderCell: (m) => {
      if (m === 0) return '';
      return `<input type="text" inputmode="decimal"
        value="${formatNumber(state.ppoCapital[m])}"
        onchange="handleValueChange('ppoCapital', null, ${m}, this.value)"
        onfocus="this.select()"
        class="cell-input text-slate-900 font-semibold">`;
    }
  });

  html += buildRow({
    label: 'Capital restant dû',
    rowBg: 'bg-[#e6e6e6]',
    labelBg: 'bg-[#e6e6e6]',
    textColor: 'text-slate-900',
    fontWeight: 'font-semibold',
    borderClass: 'border-b border-slate-300',
    renderCell: (m) => {
      if (m === 0) return '';
      return `<input type="text" inputmode="decimal"
        value="${formatNumber(calc.capitalRestantDu[m])}"
        onchange="handleValueChange('capitalRestantDu', null, ${m}, this.value)"
        onfocus="this.select()"
        title="Calculé automatiquement (PPO - Crédit payé), modifiable manuellement"
        class="cell-input text-slate-900 font-semibold">`;
    }
  });

  html += buildRow({
    label: 'Droit 300KDH',
    rowBg: 'bg-[#f4cccc]',
    labelBg: 'bg-[#f4cccc]',
    textColor: 'text-slate-950',
    fontWeight: 'font-bold',
    borderClass: 'border-b-2 border-slate-300',
    renderCell: (m) => m === 0 ? '' : `<span title="300 000 - Capital restant dû">${formatNumber(calc.droit300KDH[m])}</span>`
  });

  // Séparateur avant Montants à disposition
  html += `<tr class="h-4 bg-slate-100"><td colspan="14"></td></tr>`;

  // --- 6. MONTANTS À DISPOSITION ---
  html += buildRow({
    label: 'Montant à disposition sans imprevus',
    rowBg: 'bg-slate-200/80',
    labelBg: 'bg-slate-200',
    textColor: 'text-slate-950',
    fontWeight: 'font-bold',
    borderClass: 'border-b border-slate-300',
    renderCell: (m) => m === 0 ? '' : `<span class="text-emerald-900" title="Droit 300KDH + Reliquat M-1 + Cumul épargne">${formatNumber(calc.dispoSansImprevus[m], true)}</span>`
  });

  html += buildRow({
    label: 'Montant à disposition avec imprevus',
    rowBg: 'bg-slate-200/80',
    labelBg: 'bg-slate-200',
    textColor: 'text-slate-950',
    fontWeight: 'font-bold',
    borderClass: 'border-b border-slate-300',
    renderCell: (m) => m === 0 ? '' : `<span class="text-blue-950" title="Droit 300KDH + Reliquat M-1 avec imprévus + Cumul épargne">${formatNumber(calc.dispoAvecImprevus[m], true)}</span>`
  });

  html += `</tbody>`;
  table.innerHTML = html;
}

// =========================================================================
// RENDU DE LA VUE FOCUS MENSUELLE (OPTIMISÉE MOBILE)
// =========================================================================
function renderMobileCardView(calc) {
  const select = document.getElementById('mobileMonthSelect');
  select.innerHTML = MONTHS.map(m =>
    `<option value="${m.id}" ${m.id === selectedMonthIdx ? 'selected' : ''}>${m.label} ${m.isInitial ? '(Réf. Initiale)' : '2027'}</option>`
  ).join('');

  const m = selectedMonthIdx;
  const summaryContainer = document.getElementById('mobileSummaryCards');

  // Cartes KPI principales en haut
  summaryContainer.innerHTML = `
    <div class="bg-[#2e8b57] text-white rounded-2xl p-3.5 shadow-sm">
      <div class="text-[11px] uppercase tracking-wider opacity-85 font-medium">Restant du mois</div>
      <div class="text-xl font-bold tabular-nums mt-0.5">${formatNumber(calc.restant[m], true)} <span class="text-xs font-normal">DH</span></div>
      <div class="text-[11px] opacity-80 mt-1">Rev: ${formatNumber(calc.totalRevenus[m])} • Dép: ${formatNumber(calc.totalDepenses[m], true)}</div>
    </div>

    <div class="bg-[#92d050] text-slate-950 rounded-2xl p-3.5 shadow-sm">
      <div class="text-[11px] uppercase tracking-wider text-slate-800 font-semibold">Cumul Épargne</div>
      <div class="text-xl font-bold tabular-nums mt-0.5">${formatNumber(calc.cumulEpargne[m])} <span class="text-xs font-normal">DH</span></div>
      <div class="text-[11px] text-slate-800 mt-1">Épargne mois : +${formatNumber(state.epargne[m])} DH</div>
    </div>

    <div class="bg-[#0f2942] text-white rounded-2xl p-3.5 shadow-sm">
      <div class="text-[11px] uppercase tracking-wider text-blue-200 font-medium">Reliquat M-1</div>
      <div class="text-lg font-bold tabular-nums mt-0.5">${formatNumber(calc.reliquatM1[m], true)} <span class="text-xs font-normal">DH</span></div>
      <div class="text-[11px] text-blue-300 mt-1">Avec imprévus : ${formatNumber(calc.reliquatM1Imprevus[m], true)}</div>
    </div>

    <div class="bg-white border border-slate-200 text-slate-900 rounded-2xl p-3.5 shadow-sm">
      <div class="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Dispo (sans impr.)</div>
      <div class="text-lg font-bold tabular-nums text-emerald-700 mt-0.5">${m === 0 ? '—' : formatNumber(calc.dispoSansImprevus[m], true) + ' DH'}</div>
      <div class="text-[11px] text-slate-500 mt-1">${m === 0 ? 'Référence initiale' : 'Avec impr. : ' + formatNumber(calc.dispoAvecImprevus[m], true)}</div>
    </div>
  `;

  const sections = document.getElementById('mobileSectionsContainer');
  let html = '';

  // Section 1 : Revenus
  html += `
    <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div class="bg-[#a9d08e] px-4 py-2.5 flex items-center justify-between">
        <span class="font-bold text-slate-950 text-sm">Revenus</span>
        <span class="font-bold text-slate-950 text-sm tabular-nums">Total : ${formatNumber(calc.totalRevenus[m])} DH</span>
      </div>
      <div class="divide-y divide-slate-100">
        ${state.revenus.map(r => `
          <div class="px-4 py-2.5 flex items-center justify-between gap-3 ${r.isSpecialDarkGreen ? 'bg-[#1a3c28] text-white' : ''}">
            <span class="text-sm font-medium">${r.label}</span>
            <input type="text" inputmode="decimal"
              value="${formatNumber(r.values[m])}"
              onchange="handleValueChange('revenus', '${r.id}', ${m}, this.value)"
              onfocus="this.select()"
              class="w-32 text-right font-semibold text-sm px-2.5 py-1.5 rounded-xl border ${r.isSpecialDarkGreen ? 'bg-white/10 border-emerald-500/40 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'} focus:outline-none focus:border-blue-500">
          </div>
        `).join('')}
      </div>
    </div>
  `;

  // Section 2 : Dépenses
  html += `
    <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div class="bg-[#cccccc] px-4 py-2.5 flex items-center justify-between">
        <span class="font-bold text-slate-950 text-sm">Dépenses</span>
        <span class="font-bold text-slate-950 text-sm tabular-nums">Total : ${formatNumber(calc.totalDepenses[m], true)} DH</span>
      </div>
      <div class="divide-y divide-slate-100">
        ${state.depenses.map(d => `
          <div class="px-4 py-2.5 flex items-center justify-between gap-3">
            <span class="text-sm font-medium text-slate-700">${d.label}</span>
            <input type="text" inputmode="decimal"
              value="${formatNumber(d.values[m])}"
              onchange="handleValueChange('depenses', '${d.id}', ${m}, this.value)"
              onfocus="this.select()"
              class="w-32 text-right font-semibold text-sm px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-500">
          </div>
        `).join('')}
      </div>
    </div>
  `;

  // Section 3 : Imprévus, Épargne & Reliquats
  html += `
    <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div class="bg-[#0f2942] text-white px-4 py-2.5 font-bold text-sm">
        Épargne, Imprévus & Reliquats
      </div>
      <div class="divide-y divide-slate-100">
        <div class="px-4 py-2.5 flex items-center justify-between bg-[#9c0006] text-white">
          <span class="text-sm font-semibold">Imprévus Budget 1KDH</span>
          <input type="text" inputmode="decimal"
            value="${formatNumber(state.imprevus[m])}"
            onchange="handleValueChange('imprevus', null, ${m}, this.value)"
            onfocus="this.select()"
            class="w-32 text-right font-bold text-sm px-2.5 py-1.5 rounded-xl bg-white/15 border border-white/30 text-white focus:outline-none">
        </div>
        <div class="px-4 py-2.5 flex items-center justify-between bg-[#548235] text-slate-950">
          <span class="text-sm font-bold">Epargne du mois</span>
          <input type="text" inputmode="decimal"
            value="${formatNumber(state.epargne[m])}"
            onchange="handleValueChange('epargne', null, ${m}, this.value)"
            onfocus="this.select()"
            class="w-32 text-right font-bold text-sm px-2.5 py-1.5 rounded-xl bg-white/80 border border-slate-700/30 text-slate-950 focus:outline-none">
        </div>
        ${m === 0 ? `
          <div class="px-4 py-2.5 flex items-center justify-between">
            <span class="text-sm font-medium text-slate-700">Reliquat M-1 initial</span>
            <input type="text" inputmode="decimal"
              value="${formatNumber(state.reliquatInitDec, true)}"
              onchange="handleValueChange('reliquatInitDec', null, 0, this.value)"
              class="w-32 text-right font-semibold text-sm px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-300">
          </div>
          <div class="px-4 py-2.5 flex items-center justify-between">
            <span class="text-sm font-medium text-slate-700">Reliquat M-1 avec imprévus init.</span>
            <input type="text" inputmode="decimal"
              value="${formatNumber(state.reliquatImprevusInitDec, true)}"
              onchange="handleValueChange('reliquatImprevusInitDec', null, 0, this.value)"
              class="w-32 text-right font-semibold text-sm px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-300">
          </div>
        ` : ''}
      </div>
    </div>
  `;

  // Section 4 : Crédit & Capacité (mois 1..12)
  if (m >= 1) {
    html += `
      <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div class="bg-[#f4cccc] text-slate-950 px-4 py-2.5 flex items-center justify-between">
          <span class="font-bold text-sm">Crédit & Droit 300KDH</span>
          <span class="font-bold text-sm tabular-nums">${formatNumber(calc.droit300KDH[m])} DH</span>
        </div>
        <div class="divide-y divide-slate-100">
          <div class="px-4 py-2.5 flex items-center justify-between">
            <span class="text-sm font-medium text-slate-700">Crédit à la conso payé</span>
            <input type="text" inputmode="decimal"
              value="${formatNumber(state.creditConsoPaye[m])}"
              onchange="handleValueChange('creditConsoPaye', null, ${m}, this.value)"
              class="w-32 text-right font-semibold text-sm px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-300">
          </div>
          <div class="px-4 py-2.5 flex items-center justify-between">
            <span class="text-sm font-medium text-slate-700">PPO (Capital)</span>
            <input type="text" inputmode="decimal"
              value="${formatNumber(state.ppoCapital[m])}"
              onchange="handleValueChange('ppoCapital', null, ${m}, this.value)"
              class="w-32 text-right font-semibold text-sm px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-300">
          </div>
          <div class="px-4 py-2.5 flex items-center justify-between">
            <span class="text-sm font-medium text-slate-700">Capital restant dû</span>
            <input type="text" inputmode="decimal"
              value="${formatNumber(calc.capitalRestantDu[m])}"
              onchange="handleValueChange('capitalRestantDu', null, ${m}, this.value)"
              class="w-32 text-right font-semibold text-sm px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-300">
          </div>
        </div>
      </div>
    `;
  }

  sections.innerHTML = html;
}

// =========================================================================
// NAVIGATION ENTRE VUES & ACTIONS MODALS
// =========================================================================
function setViewMode(mode) {
  viewMode = mode;
  const tableCont = document.getElementById('tableViewContainer');
  const cardCont = document.getElementById('cardViewContainer');

  const activeCls = ['bg-emerald-600', 'text-white', 'shadow-xs'];
  const inactiveCls = ['text-slate-300', 'hover:text-white'];

  const btnsTable = [document.getElementById('btnViewDesktopTable'), document.getElementById('btnViewMobileTable')];
  const btnsCard = [document.getElementById('btnViewDesktopCard'), document.getElementById('btnViewMobileCard')];

  if (mode === 'table') {
    tableCont.classList.remove('hidden');
    cardCont.classList.add('hidden');
    btnsTable.forEach(b => { if (b) { b.classList.add(...activeCls); b.classList.remove(...inactiveCls); } });
    btnsCard.forEach(b => { if (b) { b.classList.remove(...activeCls); b.classList.add(...inactiveCls); } });
  } else {
    tableCont.classList.add('hidden');
    cardCont.classList.remove('hidden');
    cardCont.classList.add('flex');
    btnsCard.forEach(b => { if (b) { b.classList.add(...activeCls); b.classList.remove(...inactiveCls); } });
    btnsTable.forEach(b => { if (b) { b.classList.remove(...activeCls); b.classList.add(...inactiveCls); } });
  }
  renderAll();
}

function selectMonth(idx) {
  selectedMonthIdx = Math.max(0, Math.min(12, idx));
  renderAll();
}

function changeSelectedMonth(delta) {
  selectMonth(selectedMonthIdx + delta);
}

function openAddRowModal() {
  document.getElementById('addRowModal').classList.remove('hidden');
  document.getElementById('addRowModal').classList.add('flex');
  document.getElementById('newRowLabel').focus();
}

function closeAddRowModal() {
  document.getElementById('addRowModal').classList.add('hidden');
  document.getElementById('addRowModal').classList.remove('flex');
}

function confirmAddRow() {
  const section = document.getElementById('newRowSection').value;
  const label = document.getElementById('newRowLabel').value.trim();
  const defaultVal = parseFrenchNumber(document.getElementById('newRowDefaultVal').value);

  if (!label) return;

  const newRow = {
    id: 'custom_' + Date.now(),
    label,
    isCustom: true,
    values: Array(13).fill(defaultVal)
  };

  if (section === 'revenus') {
    state.revenus.push(newRow);
  } else {
    state.depenses.push(newRow);
  }

  document.getElementById('newRowLabel').value = '';
  document.getElementById('newRowDefaultVal').value = '0';
  closeAddRowModal();
  saveState();
  renderAll();
}

function openResetModal() {
  document.getElementById('resetModal').classList.remove('hidden');
  document.getElementById('resetModal').classList.add('flex');
}

function closeResetModal() {
  document.getElementById('resetModal').classList.add('hidden');
  document.getElementById('resetModal').classList.remove('flex');
}

function confirmReset() {
  state = getDefaultState();
  dismissPropagateBanner();
  saveState();
  closeResetModal();
  renderAll();
}

// =========================================================================
// EXPORT CSV COMPATIBLE EXCEL (SÉPARATEUR POINT-VIRGULE & UTF-8 BOM)
// =========================================================================
function exportToCSV() {
  const calc = computeBudget();
  const rows = [];

  // En-tête
  rows.push(['Fin décembre (Init)', 'Budget 2027', ...MONTHS.slice(1).map(m => m.label)]);

  // Revenus
  state.revenus.forEach(r => {
    rows.push([formatNumber(r.values[0]), r.label, ...r.values.slice(1).map(v => formatNumber(v))]);
  });
  rows.push([formatNumber(calc.totalRevenus[0]), 'total', ...calc.totalRevenus.slice(1).map(v => formatNumber(v))]);
  rows.push([]);

  // Reliquats
  rows.push([formatNumber(calc.reliquatM1[0], true), 'Reliquat M-1', ...calc.reliquatM1.slice(1).map(v => formatNumber(v, true))]);
  rows.push([formatNumber(calc.reliquatM1Imprevus[0], true), 'Reliquat M-1 avec imprevus', ...calc.reliquatM1Imprevus.slice(1).map(v => formatNumber(v, true))]);

  // Dépenses
  state.depenses.forEach(d => {
    rows.push([formatNumber(d.values[0]), d.label, ...d.values.slice(1).map(v => formatNumber(v))]);
  });
  rows.push([formatNumber(calc.totalDepenses[0], true), 'Depenses', ...calc.totalDepenses.slice(1).map(v => formatNumber(v, true))]);

  // Solde & Épargne
  rows.push([formatNumber(calc.restant[0], true), 'Restant', ...calc.restant.slice(1).map(v => formatNumber(v, true))]);
  rows.push([formatNumber(state.imprevus[0]), 'Imprévus Budget 1KDH', ...state.imprevus.slice(1).map(v => formatNumber(v))]);
  rows.push([formatNumber(state.epargne[0]), 'Epargne', ...state.epargne.slice(1).map(v => formatNumber(v))]);
  rows.push([formatNumber(calc.cumulEpargne[0]), 'Cumul epargne', ...calc.cumulEpargne.slice(1).map(v => formatNumber(v))]);
  rows.push([]);

  // Crédit
  rows.push(['', 'Crédit à la conso payé', ...state.creditConsoPaye.slice(1).map(v => formatNumber(v))]);
  rows.push(['', 'PPO', ...state.ppoCapital.slice(1).map(v => formatNumber(v))]);
  rows.push(['', 'Capital restant dû', ...calc.capitalRestantDu.slice(1).map(v => formatNumber(v))]);
  rows.push(['', 'Droit 300KDH', ...calc.droit300KDH.slice(1).map(v => formatNumber(v))]);
  rows.push([]);

  // Disponibilités
  rows.push(['', 'Montant à disposition sans imprevus', ...calc.dispoSansImprevus.slice(1).map(v => formatNumber(v, true))]);
  rows.push(['', 'Montant à disposition avec imprevus', ...calc.dispoAvecImprevus.slice(1).map(v => formatNumber(v, true))]);

  const csvContent = '\uFEFF' + rows.map(r => r.join(';')).join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Budget_2027.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// =========================================================================
// SAUVEGARDE JSON & SYNCHRONISATION GITHUB
// =========================================================================
function exportToJSON() {
  const payload = { version: 1, ...state };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Budget_2027_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function importFromJSON(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      state = { ...getDefaultState(), ...parsed };
      saveState();
      renderAll();
      setSyncFeedback('Données JSON importées avec succès.', 'success');
    } catch (err) {
      setSyncFeedback('Fichier JSON invalide : ' + err.message, 'error');
    }
    event.target.value = '';
  };
  reader.readAsText(file);
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  bytes.forEach(b => { binary += String.fromCharCode(b); });
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const binary = atob(b64.replace(/\n/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function updateSyncStatusUI(status = null) {
  const dot = document.getElementById('syncStatusDot');
  const lastModEl = document.getElementById('syncLastModified');
  if (lastModEl && state.lastModified) {
    lastModEl.textContent = new Date(state.lastModified).toLocaleString('fr-FR');
  }
  if (!dot) return;
  const cfg = getGhConfig();
  dot.className = 'w-2 h-2 rounded-full inline-block';
  if (status === 'syncing') {
    dot.classList.add('bg-amber-400', 'animate-pulse');
  } else if (status === 'error') {
    dot.classList.add('bg-rose-500');
  } else if (status === 'ok' || (cfg.repo && cfg.token && cfg.autoSync)) {
    dot.classList.add('bg-emerald-400');
  } else {
    dot.classList.add('bg-slate-400');
  }
}

function setSyncFeedback(msg, type = 'info') {
  const el = document.getElementById('syncFeedback');
  if (!el) return;
  el.textContent = msg;
  el.className = 'text-xs rounded-xl px-3 py-2 mt-2 ';
  if (type === 'success') el.classList.add('bg-emerald-50', 'text-emerald-700', 'border', 'border-emerald-200');
  else if (type === 'error') el.classList.add('bg-rose-50', 'text-rose-700', 'border', 'border-rose-200');
  else el.classList.add('bg-blue-50', 'text-blue-700', 'border', 'border-blue-200');
  el.classList.remove('hidden');
}

function openSyncModal() {
  const cfg = getGhConfig();
  document.getElementById('ghRepo').value = cfg.repo || '';
  document.getElementById('ghBranch').value = cfg.branch || 'main';
  document.getElementById('ghPath').value = cfg.path || 'data/budget-data.json';
  document.getElementById('ghToken').value = cfg.token || '';
  document.getElementById('ghAutoSync').checked = !!cfg.autoSync;
  document.getElementById('syncFeedback')?.classList.add('hidden');
  updateSyncStatusUI();
  document.getElementById('syncModal').classList.remove('hidden');
  document.getElementById('syncModal').classList.add('flex');
}

function closeSyncModal() {
  document.getElementById('syncModal').classList.add('hidden');
  document.getElementById('syncModal').classList.remove('flex');
}

function saveGhConfigFromModal() {
  const cfg = {
    repo: document.getElementById('ghRepo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, ''),
    branch: document.getElementById('ghBranch').value.trim() || 'main',
    path: document.getElementById('ghPath').value.trim() || 'data/budget-data.json',
    token: document.getElementById('ghToken').value.trim(),
    autoSync: document.getElementById('ghAutoSync').checked
  };
  saveGhConfigToStorage(cfg);
  updateSyncStatusUI();
  setSyncFeedback('Configuration GitHub enregistrée dans ce navigateur.', 'success');
  return cfg;
}

async function pushToGitHub(silent = false) {
  const cfg = silent ? getGhConfig() : saveGhConfigFromModal();
  if (!cfg.repo || !cfg.token) {
    if (!silent) setSyncFeedback('Veuillez renseigner le dépôt (owner/repo) et le Token GitHub.', 'error');
    return;
  }

  updateSyncStatusUI('syncing');
  const apiUrl = `https://api.github.com/repos/${cfg.repo}/contents/${cfg.path}`;
  const headers = {
    Authorization: `Bearer ${cfg.token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json'
  };

  try {
    let sha = undefined;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.branch)}`, { headers });
    if (getRes.ok) {
      const existing = await getRes.json();
      sha = existing.sha;
    } else if (getRes.status !== 404) {
      throw new Error(`Erreur lecture GitHub (${getRes.status})`);
    }

    const payload = { version: 1, ...state };
    const content = utf8ToBase64(JSON.stringify(payload, null, 2) + '\n');
    const body = {
      message: `Mise à jour budget 2027 (${new Date().toLocaleString('fr-FR')})`,
      content,
      branch: cfg.branch,
      ...(sha ? { sha } : {})
    };

    const putRes = await fetch(apiUrl, { method: 'PUT', headers, body: JSON.stringify(body) });
    if (!putRes.ok) {
      const errData = await putRes.json().catch(() => ({}));
      throw new Error(errData.message || `Erreur HTTP ${putRes.status}`);
    }

    updateSyncStatusUI('ok');
    if (!silent) setSyncFeedback('Données sauvegardées sur GitHub avec succès !', 'success');
  } catch (err) {
    console.error('GitHub push error:', err);
    updateSyncStatusUI('error');
    if (!silent) setSyncFeedback('Échec envoi GitHub : ' + err.message, 'error');
  }
}

async function pullFromGitHub(silent = false) {
  const cfg = silent ? getGhConfig() : saveGhConfigFromModal();
  if (!cfg.repo) {
    if (!silent) setSyncFeedback('Veuillez renseigner le dépôt (owner/repo).', 'error');
    return;
  }

  updateSyncStatusUI('syncing');
  const apiUrl = `https://api.github.com/repos/${cfg.repo}/contents/${cfg.path}?ref=${encodeURIComponent(cfg.branch)}`;
  const headers = { Accept: 'application/vnd.github+json' };
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;

  try {
    const res = await fetch(apiUrl, { headers, cache: 'no-store' });
    if (!res.ok) throw new Error(`Erreur HTTP ${res.status}`);
    const data = await res.json();
    const remoteState = JSON.parse(base64ToUtf8(data.content));

    if (silent && state.lastModified && remoteState.lastModified) {
      if (new Date(remoteState.lastModified) <= new Date(state.lastModified)) {
        updateSyncStatusUI('ok');
        return;
      }
    }

    state = { ...getDefaultState(), ...remoteState };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    renderAll();
    updateSyncStatusUI('ok');
    if (!silent) setSyncFeedback('Données chargées depuis GitHub !', 'success');
  } catch (err) {
    console.error('GitHub pull error:', err);
    updateSyncStatusUI('error');
    if (!silent) setSyncFeedback('Échec chargement GitHub : ' + err.message, 'error');
  }
}

// =========================================================================
// AUTHENTIFICATION DOUBLE : IDENTIFIANT/MDP (SHA-256) + TOKEN GITHUB PRIVÉ
// =========================================================================
const AUTH_CRED_HASH = 'adf5c309de175dd1a1564dbab291dca135968709b55fa6a4c2a933bdaf88e980';
const SESSION_UNLOCK_KEY = 'budget_2027_session_unlocked';

async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

function showAppUnlocked() {
  document.getElementById('authGate').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  setViewMode(viewMode);
}

function showAuthGate() {
  const cfg = getGhConfig();
  const repoInput = document.getElementById('authRepo');
  if (repoInput) repoInput.value = cfg.repo || 'Therickoh/budget-2027-data';

  const hasSavedToken = !!(cfg.token && cfg.repo);
  const tokenGroup = document.getElementById('authTokenGroup');
  const tokenInput = document.getElementById('authToken');
  if (tokenGroup && tokenInput) {
    if (hasSavedToken) {
      tokenGroup.classList.add('hidden');
      tokenInput.required = false;
    } else {
      tokenGroup.classList.remove('hidden');
      tokenInput.required = true;
    }
  }

  document.getElementById('authGate').classList.remove('hidden');
  document.getElementById('appShell').classList.add('hidden');
}

async function loginWithGitHub(event) {
  event.preventDefault();
  const user = document.getElementById('authUser').value.trim();
  const pass = document.getElementById('authPass').value;
  const repo = document.getElementById('authRepo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
  const typedToken = document.getElementById('authToken').value.trim();
  const cfg = getGhConfig();
  const token = typedToken || cfg.token;

  const errEl = document.getElementById('authError');
  const btn = document.getElementById('authSubmitBtn');

  errEl.classList.add('hidden');

  const inputHash = await sha256Hex(`${user}:${pass}`);
  if (inputHash !== AUTH_CRED_HASH) {
    errEl.textContent = 'Identifiant ou mot de passe incorrect.';
    errEl.classList.remove('hidden');
    return;
  }

  if (!repo || !token) {
    document.getElementById('authTokenGroup')?.classList.remove('hidden');
    errEl.textContent = 'Première connexion sur cet appareil : veuillez entrer votre Token GitHub.';
    errEl.classList.remove('hidden');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Connexion...';

  try {
    const branch = cfg.branch || 'main';
    const path = cfg.path || 'budget-data.json';
    const apiUrl = `https://api.github.com/repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`;
    const res = await fetch(apiUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json'
      },
      cache: 'no-store'
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new Error('Token GitHub invalide ou permissions insuffisantes.');
      }
      if (res.status === 404) {
        throw new Error(`Dépôt « ${repo} » ou fichier « ${path} » introuvable.`);
      }
      throw new Error(`Erreur GitHub (${res.status})`);
    }

    const data = await res.json();
    const remoteState = JSON.parse(base64ToUtf8(data.content));

    saveGhConfigToStorage({ repo, branch, path, token, autoSync: true });
    sessionStorage.setItem(SESSION_UNLOCK_KEY, '1');
    state = { ...getDefaultState(), ...remoteState };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

    document.getElementById('authPass').value = '';
    document.getElementById('authToken').value = '';
    showAppUnlocked();
    renderAll();
  } catch (err) {
    errEl.textContent = err.message || 'Impossible de se connecter à GitHub.';
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Se connecter et déverrouiller';
  }
}

function logoutGitHub() {
  sessionStorage.removeItem(SESSION_UNLOCK_KEY);
  closeSyncModal();
  showAuthGate();
}

async function initAuthAndData() {
  const cfg = getGhConfig();
  const isSessionUnlocked = sessionStorage.getItem(SESSION_UNLOCK_KEY) === '1';
  if (!isSessionUnlocked || !cfg.token || !cfg.repo) {
    showAuthGate();
    return;
  }
  showAppUnlocked();
  await pullFromGitHub(true);
  updateSyncStatusUI();
}

// =========================================================================
// INITIALISATION GLOBALE
// =========================================================================
function renderAll() {
  document.getElementById('chkCarryOverDec').checked = !!state.carryOverDecInitial;
  const calc = computeBudget();
  renderTable(calc);
  renderMobileCardView(calc);
  updateSyncStatusUI();
}

window.addEventListener('DOMContentLoaded', () => {
  initAuthAndData();
});
