```javascript
"use strict";

/* =========================================================
   NC WHALE STAKE — MAIN.JS
   ethers.js v5.7.2
========================================================= */

/* =========================================================
   GLOBAL STATE
========================================================= */

let provider = null;
let signer = null;
let account = "";

let usdtContract = null;
let ncContract = null;
let packageContract = null;
let stakingContract = null;
let coreContract = null;

let selectedPackage = null;
let loadedPackages = [];

let refreshTimer = null;
let countdownTimer = null;
let isLoading = false;


/* =========================================================
   SHORTCUTS
========================================================= */

const ABI = window.NC_WHALE_ABI;

function el(id) {
  return document.getElementById(id);
}

function isAddress(value) {
  try {
    return ethers.utils.isAddress(value);
  } catch {
    return false;
  }
}

function zeroAddress() {
  return ethers.constants.AddressZero;
}


/* =========================================================
   FORMATTERS
========================================================= */

function formatToken(
  value,
  decimals = 18,
  maximumFractionDigits = 4
) {
  try {
    const formatted = ethers.utils.formatUnits(
      value,
      decimals
    );

    return Number(formatted).toLocaleString(
      undefined,
      {
        maximumFractionDigits
      }
    );
  } catch {
    return "0";
  }
}

function formatUsdt(value) {
  return (
    formatToken(
      value,
      CONFIG.USDT_DECIMALS,
      4
    ) + " USDT"
  );
}

function formatNc(value) {
  return (
    formatToken(
      value,
      CONFIG.NC_DECIMALS,
      4
    ) + " NC"
  );
}

function formatPercentFromBps(bps) {
  const value = Number(bps) / 100;

  return (
    value.toLocaleString(
      undefined,
      {
        maximumFractionDigits: 2
      }
    ) + "%"
  );
}

function formatDuration(seconds) {
  const total = Number(seconds);

  if (!Number.isFinite(total) || total <= 0) {
    return "0 seconds";
  }

  const days = Math.floor(total / 86400);

  if (
    days > 0 &&
    total % 86400 === 0
  ) {
    return `${days} day${days === 1 ? "" : "s"}`;
  }

  const hours = Math.floor(total / 3600);

  if (
    hours > 0 &&
    total % 3600 === 0
  ) {
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }

  const minutes = Math.floor(total / 60);

  if (
    minutes > 0 &&
    total % 60 === 0
  ) {
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }

  return `${total} seconds`;
}

function formatCountdown(seconds) {
  let total = Math.max(
    0,
    Math.floor(Number(seconds))
  );

  if (total <= 0) {
    return "Matured";
  }

  const days = Math.floor(total / 86400);
  total %= 86400;

  const hours = Math.floor(total / 3600);
  total %= 3600;

  const minutes = Math.floor(total / 60);
  const secs = total % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m ${secs}s`;
  }

  if (hours > 0) {
    return `${hours}h ${minutes}m ${secs}s`;
  }

  return `${minutes}m ${secs}s`;
}

function formatDate(timestamp) {
  const value = Number(timestamp);

  if (!value) {
    return "-";
  }

  return new Date(
    value * 1000
  ).toLocaleString();
}


/* =========================================================
   STATUS AND MODAL
========================================================= */

function setStatus(
  message,
  type = "info"
) {
  const box = el("statusBox");

  if (!box) return;

  box.className =
    `status-box ${type}`;

  box.textContent = message;
}

function openTransactionModal(
  title,
  message
) {
  const modal = el("transactionModal");

  if (!modal) return;

  el("modalTitle").textContent =
    title || "Processing Transaction";

  el("modalMessage").textContent =
    message ||
    "Please confirm the transaction in your wallet.";

  el("modalSpinner").classList.remove(
    "hidden"
  );

  el("closeModalBtn").classList.add(
    "hidden"
  );

  modal.classList.remove("hidden");
}

function showTransactionResult(
  title,
  message
) {
  const modal = el("transactionModal");

  if (!modal) return;

  el("modalTitle").textContent = title;
  el("modalMessage").textContent = message;

  el("modalSpinner").classList.add(
    "hidden"
  );

  el("closeModalBtn").classList.remove(
    "hidden"
  );

  modal.classList.remove("hidden");
}

function closeTransactionModal() {
  el("transactionModal")?.classList.add(
    "hidden"
  );
}


/* =========================================================
   ERROR HANDLING
========================================================= */

function getErrorMessage(error) {
  console.error(error);

  return (
    error?.reason ||
    error?.error?.message ||
    error?.data?.message ||
    error?.message ||
    "Unknown error"
  );
}


/* =========================================================
   WALLET PROVIDER PICKER
========================================================= */

function getInjectedProvider() {
  if (!window.ethereum) {
    return null;
  }

  const providers =
    window.ethereum.providers;

  if (
    Array.isArray(providers) &&
    providers.length > 0
  ) {
    const bitget = providers.find(
      (item) =>
        item.isBitKeep ||
        item.isBitget
    );

    if (bitget) {
      return bitget;
    }

    const metamask = providers.find(
      (item) => item.isMetaMask
    );

    if (metamask) {
      return metamask;
    }

    return providers[0];
  }

  return window.ethereum;
}


/* =========================================================
   NETWORK
========================================================= */

async function ensureCorrectNetwork(
  ethereumProvider
) {
  const currentChainId =
    await ethereumProvider.request({
      method: "eth_chainId"
    });

  if (
    currentChainId.toLowerCase() ===
    CONFIG.CHAIN_ID_HEX.toLowerCase()
  ) {
    return;
  }

  await switchToBscNetwork(
    ethereumProvider
  );
}


/* =========================================================
   CONTRACT INITIALIZATION
========================================================= */

function initializeContracts() {
  usdtContract = new ethers.Contract(
    CONFIG.USDT_ADDRESS,
    ABI.ERC20,
    signer
  );

  ncContract = new ethers.Contract(
    CONFIG.NC_ADDRESS,
    ABI.ERC20,
    signer
  );

  packageContract = new ethers.Contract(
    CONFIG.PACKAGE_ADDRESS,
    ABI.PACKAGE,
    signer
  );

  stakingContract = new ethers.Contract(
    CONFIG.STAKING_ADDRESS,
    ABI.STAKING,
    signer
  );

  coreContract = new ethers.Contract(
    CONFIG.CORE_ADDRESS,
    ABI.CORE,
    signer
  );
}


/* =========================================================
   CONNECT WALLET
========================================================= */

async function connectWallet() {
  try {
    const injectedProvider =
      getInjectedProvider();

    if (!injectedProvider) {
      throw new Error(
        "MetaMask or Bitget Wallet was not found."
      );
    }

    setStatus(
      "Connecting wallet...",
      "info"
    );

    await ensureCorrectNetwork(
      injectedProvider
    );

    provider =
      new ethers.providers.Web3Provider(
        injectedProvider,
        "any"
      );

    await provider.send(
      "eth_requestAccounts",
      []
    );

    signer = provider.getSigner();
    account = await signer.getAddress();

    initializeContracts();

    el("walletAddressBtn").textContent =
      shortAddress(account);

    el("connectBtn").textContent =
      "Connected";

    el("copyReferralBtn").disabled =
      false;

    buildReferralDisplay();

    await loadAll();

    startAutomaticRefresh();

    setStatus(
      "Wallet connected successfully.",
      "success"
    );

  } catch (error) {
    setStatus(
      "Connect failed: " +
      getErrorMessage(error),
      "error"
    );
  }
}


/* =========================================================
   REFERRAL
========================================================= */

function buildReferralDisplay() {
  if (!account) return;

  const input =
    el("referralLinkInput");

  if (input) {
    input.value =
      buildReferralLink(account);
  }
}

function applyReferralFromUrl() {
  const referral =
    getReferralFromUrl();

  const sponsorInput =
    el("sponsorInput");

  if (
    referral &&
    sponsorInput
  ) {
    sponsorInput.value =
      ethers.utils.getAddress(
        referral
      );
  }
}

async function copyReferralLink() {
  try {
    const value =
      el("referralLinkInput")?.value;

    if (!value) {
      throw new Error(
        "Referral link is not available."
      );
    }

    await navigator.clipboard.writeText(
      value
    );

    setStatus(
      "Referral link copied.",
      "success"
    );

  } catch (error) {
    setStatus(
      "Copy failed: " +
      getErrorMessage(error),
      "error"
    );
  }
}


/* =========================================================
   LOAD ALL
========================================================= */

async function loadAll() {
  if (
    !account ||
    !coreContract ||
    isLoading
  ) {
    return;
  }

  isLoading = true;

  try {
    await Promise.all([
      loadWalletOverview(),
      loadReferralData(),
      loadPackages(),
      loadStakes(),
      loadContractInformation()
    ]);

    await updateAllowance();

  } catch (error) {
    setStatus(
      "Load error: " +
      getErrorMessage(error),
      "error"
    );

  } finally {
    isLoading = false;
  }
}


/* =========================================================
   WALLET OVERVIEW
========================================================= */

async function loadWalletOverview() {
  const [
    usdtBalance,
    ncBalance,
    totalPurchased,
    referralReceived,
    purchaseCount,
    stakeCount
  ] = await Promise.all([
    usdtContract.balanceOf(account),

    ncContract.balanceOf(account),

    coreContract.totalPurchasedUSDT(
      account
    ),

    coreContract
      .totalReferralReceivedUSDT(
        account
      ),

    coreContract.purchaseCountOf(
      account
    ),

    stakingContract.stakesCount(
      account
    )
  ]);

  el("walletUsdt").textContent =
    formatUsdt(usdtBalance);

  el("walletNc").textContent =
    formatNc(ncBalance);

  el("totalPurchased").textContent =
    formatUsdt(totalPurchased);

  el("referralReceived").textContent =
    formatUsdt(referralReceived);

  el("purchaseCount").textContent =
    purchaseCount.toString();

  el("stakeCount").textContent =
    stakeCount.toString();
}


/* =========================================================
   REFERRAL DATA
========================================================= */

async function loadReferralData() {
  const [
    referralBps,
    sponsorLocked,
    sponsor
  ] = await Promise.all([
    coreContract.referralBps(),

    coreContract.sponsorLocked(
      account
    ),

    coreContract.sponsorOf(
      account
    )
  ]);

  el("referralPercentBadge").textContent =
    formatPercentFromBps(
      referralBps
    );

  el("sponsorStatus").textContent =
    sponsorLocked
      ? "Locked"
      : "Unlocked";

  if (
    sponsorLocked &&
    sponsor !== zeroAddress()
  ) {
    el("lockedSponsor").textContent =
      shortAddress(sponsor);

    el("sponsorInput").value =
      sponsor;

    el("sponsorInput").disabled =
      true;
  } else {
    el("lockedSponsor").textContent =
      "Not registered";

    el("sponsorInput").disabled =
      false;

    applyReferralFromUrl();
  }
}


/* =========================================================
   LOAD PACKAGES
========================================================= */

async function loadPackages() {
  const packageList =
    el("packageList");

  if (!packageList) return;

  const countRaw =
    await packageContract.packageCount();

  const count =
    Math.min(
      Number(countRaw),
      CONFIG.MAX_PACKAGE_SCAN
    );

  loadedPackages = [];
  packageList.innerHTML = "";

  if (count === 0) {
    packageList.innerHTML = `
      <div class="loading-card">
        No package has been created yet.
        Create a package from the Owner DApp first.
      </div>
    `;

    clearSelectedPackage();
    return;
  }

  for (
    let packageId =
      CONFIG.PACKAGE_ID_START;

    packageId <= count;

    packageId++
  ) {
    try {
      const [
        packageData,
        rewardNC,
        totalData,
        referralData
      ] = await Promise.all([
        packageContract.getPackage(
          packageId
        ),

        packageContract.packageRewardNC(
          packageId
        ),

        packageContract.packageTotalNC(
          packageId
        ),

        coreContract
          .referralAmountForPackage(
            packageId
          )
      ]);

      const data = {
        packageId,
        name:
          packageData.name_ ??
          packageData[0],

        priceUSDT:
          packageData.priceUSDT_ ??
          packageData[1],

        principalNC:
          packageData.principalNC_ ??
          packageData[2],

        dailyRewardBps:
          packageData.dailyRewardBps_ ??
          packageData[3],

        lockSeconds:
          packageData.lockSeconds_ ??
          packageData[4],

        active:
          packageData.active_ ??
          packageData[5],

        rewardNC,

        totalNC:
          totalData.totalNC_ ??
          totalData[2],

        referralUSDT:
          referralData.referralUSDT ??
          referralData[0],

        ownerUSDT:
          referralData.ownerUSDT ??
          referralData[1]
      };

      loadedPackages.push(data);

      packageList.appendChild(
        createPackageCard(data)
      );

    } catch (error) {
      console.error(
        `Package ${packageId} error`,
        error
      );
    }
  }

  if (
    selectedPackage
  ) {
    const refreshed =
      loadedPackages.find(
        (item) =>
          item.packageId ===
          selectedPackage.packageId
      );

    if (refreshed) {
      selectPackage(
        refreshed.packageId
      );
    } else {
      clearSelectedPackage();
    }
  }
}


/* =========================================================
   PACKAGE CARD
========================================================= */

function createPackageCard(data) {
  const card =
    document.createElement("article");

  card.className =
    "package-card" +
    (data.active ? "" : " inactive");

  card.dataset.packageId =
    String(data.packageId);

  card.innerHTML = `
    <div class="package-head">
      <h3 class="package-name">
        ${escapeHtml(data.name)}
      </h3>

      <span class="package-id">
        #${data.packageId}
      </span>
    </div>

    <div class="package-price">
      ${formatToken(
        data.priceUSDT,
        CONFIG.USDT_DECIMALS,
        4
      )}

      <small>USDT</small>
    </div>

    <div class="package-details">

      <div class="package-detail-row">
        <span>NC Principal</span>
        <strong>
          ${formatNc(data.principalNC)}
        </strong>
      </div>

      <div class="package-detail-row">
        <span>Daily Reward</span>
        <strong>
          ${formatPercentFromBps(
            data.dailyRewardBps
          )}
        </strong>
      </div>

      <div class="package-detail-row">
        <span>Stake Duration</span>
        <strong>
          ${formatDuration(
            data.lockSeconds
          )}
        </strong>
      </div>

      <div class="package-detail-row">
        <span>Total Reward</span>
        <strong>
          ${formatNc(data.rewardNC)}
        </strong>
      </div>

      <div class="package-detail-row">
        <span>Claim at Maturity</span>
        <strong>
          ${formatNc(data.totalNC)}
        </strong>
      </div>

      <div class="package-detail-row">
        <span>Status</span>
        <strong>
          ${data.active
            ? "Active"
            : "Inactive"}
        </strong>
      </div>

    </div>

    <button
      class="btn ${
        data.active
          ? "btn-cyan"
          : "btn-dark"
      }"
      type="button"
      ${data.active ? "" : "disabled"}
    >
      ${
        data.active
          ? "Select Package"
          : "Package Inactive"
      }
    </button>
  `;

  const button =
    card.querySelector("button");

  button?.addEventListener(
    "click",
    () => {
      selectPackage(
        data.packageId
      );
    }
  );

  return card;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}


/* =========================================================
   SELECT PACKAGE
========================================================= */

function selectPackage(packageId) {
  const data =
    loadedPackages.find(
      (item) =>
        item.packageId ===
        Number(packageId)
    );

  if (!data || !data.active) {
    return;
  }

  selectedPackage = data;

  document
    .querySelectorAll(
      ".package-card"
    )
    .forEach((card) => {
      card.classList.toggle(
        "selected",
        Number(card.dataset.packageId) ===
          data.packageId
      );
    });

  el("selectedPackageName").textContent =
    data.name;

  el("selectedPackageId").textContent =
    String(data.packageId);

  el("selectedPackagePrice").textContent =
    formatUsdt(data.priceUSDT);

  el("selectedPrincipalNc").textContent =
    formatNc(data.principalNC);

  el("selectedDailyReward").textContent =
    formatPercentFromBps(
      data.dailyRewardBps
    );

  el("selectedLockTime").textContent =
    formatDuration(data.lockSeconds);

  el("selectedRewardNc").textContent =
    formatNc(data.rewardNC);

  el("selectedTotalNc").textContent =
    formatNc(data.totalNC);

  el("selectedReferralUsdt").textContent =
    formatUsdt(data.referralUSDT);

  el("selectedOwnerUsdt").textContent =
    formatUsdt(data.ownerUSDT);

  el("approveBtn").disabled =
    !account;

  el("buyBtn").disabled =
    true;

  updateAllowance();

  setStatus(
    `Selected package: ${data.name}`,
    "info"
  );
}

function clearSelectedPackage() {
  selectedPackage = null;

  el("selectedPackageName").textContent =
    "None";

  el("selectedPackageId").textContent =
    "-";

  el("selectedPackagePrice").textContent =
    "0 USDT";

  el("selectedPrincipalNc").textContent =
    "0 NC";

  el("selectedDailyReward").textContent =
    "0%";

  el("selectedLockTime").textContent =
    "0";

  el("selectedRewardNc").textContent =
    "0 NC";

  el("selectedTotalNc").textContent =
    "0 NC";

  el("selectedReferralUsdt").textContent =
    "0 USDT";

  el("selectedOwnerUsdt").textContent =
    "0 USDT";

  el("approveBtn").disabled = true;
  el("buyBtn").disabled = true;
}


/* =========================================================
   ALLOWANCE
========================================================= */

async function updateAllowance() {
  if (
    !account ||
    !usdtContract
  ) {
    return;
  }

  const allowance =
    await usdtContract.allowance(
      account,
      CONFIG.CORE_ADDRESS
    );

  el("usdtAllowance").textContent =
    formatUsdt(allowance);

  if (!selectedPackage) {
    el("approveBtn").disabled =
      true;

    el("buyBtn").disabled =
      true;

    return;
  }

  const hasAllowance =
    allowance.gte(
      selectedPackage.priceUSDT
    );

  el("approveBtn").disabled =
    hasAllowance;

  el("buyBtn").disabled =
    !hasAllowance;
}


/* =========================================================
   APPROVE USDT
========================================================= */

async function approveSelectedPackage() {
  if (!account) {
    setStatus(
      "Connect wallet first.",
      "warning"
    );

    return;
  }

  if (!selectedPackage) {
    setStatus(
      "Select a package first.",
      "warning"
    );

    return;
  }

  try {
    openTransactionModal(
      "Approve USDT",
      "Please confirm the USDT approval in your wallet."
    );

    const tx =
      await usdtContract.approve(
        CONFIG.CORE_ADDRESS,
        selectedPackage.priceUSDT
      );

    el("modalMessage").textContent =
      "Approval submitted. Waiting for confirmation...";

    const receipt = await tx.wait();

    showTransactionResult(
      "Approval Successful",
      `Transaction confirmed: ${shortAddress(
        receipt.transactionHash,
        10,
        8
      )}`
    );

    await updateAllowance();

    setStatus(
      "USDT approval successful.",
      "success"
    );

  } catch (error) {
    showTransactionResult(
      "Approval Failed",
      getErrorMessage(error)
    );

    setStatus(
      "Approval failed: " +
      getErrorMessage(error),
      "error"
    );
  }
}


/* =========================================================
   BUY PACKAGE
========================================================= */

async function buySelectedPackage() {
  if (!account) {
    setStatus(
      "Connect wallet first.",
      "warning"
    );

    return;
  }

  if (!selectedPackage) {
    setStatus(
      "Select a package first.",
      "warning"
    );

    return;
  }

  try {
    const paused =
      await coreContract.buyPaused();

    if (paused) {
      throw new Error(
        "Buying is currently paused."
      );
    }

    let sponsor =
      el("sponsorInput")
        ?.value
        ?.trim() || "";

    const locked =
      await coreContract.sponsorLocked(
        account
      );

    if (locked) {
      sponsor =
        await coreContract.sponsorOf(
          account
        );
    } else if (
      !sponsor ||
      !isAddress(sponsor) ||
      sponsor.toLowerCase() ===
        account.toLowerCase()
    ) {
      sponsor =
        zeroAddress();
    }

    const allowance =
      await usdtContract.allowance(
        account,
        CONFIG.CORE_ADDRESS
      );

    if (
      allowance.lt(
        selectedPackage.priceUSDT
      )
    ) {
      throw new Error(
        "USDT allowance is insufficient."
      );
    }

    openTransactionModal(
      "Buy & Auto Stake",
      "Please confirm the package purchase in your wallet."
    );

    const tx =
      await coreContract.buyPackage(
        selectedPackage.packageId,
        sponsor
      );

    el("modalMessage").textContent =
      "Purchase submitted. Waiting for confirmation...";

    const receipt = await tx.wait();

    showTransactionResult(
      "Purchase Successful",
      `Package purchased and stake created. Tx: ${shortAddress(
        receipt.transactionHash,
        10,
        8
      )}`
    );

    setStatus(
      "Package purchased and auto stake created successfully.",
      "success"
    );

    await loadAll();

  } catch (error) {
    showTransactionResult(
      "Purchase Failed",
      getErrorMessage(error)
    );

    setStatus(
      "Purchase failed: " +
      getErrorMessage(error),
      "error"
    );
  }
}


/* =========================================================
   LOAD STAKES
========================================================= */

async function loadStakes() {
  if (
    !account ||
    !stakingContract
  ) {
    return;
  }

  const stakeList =
    el("stakeList");

  const [
    countRaw,
    claimedTotal,
    stakingNcBalance
  ] = await Promise.all([
    stakingContract.stakesCount(
      account
    ),

    stakingContract.userTotalClaimedNC(
      account
    ),

    ncContract.balanceOf(
      CONFIG.STAKING_ADDRESS
    )
  ]);

  const count =
    Math.min(
      Number(countRaw),
      CONFIG.MAX_STAKE_SCAN
    );

  stakeList.innerHTML = "";

  let activePrincipal =
    ethers.BigNumber.from(0);

  let pendingReward =
    ethers.BigNumber.from(0);

  let maturedTotal =
    ethers.BigNumber.from(0);

  let nearestEndTime = null;

  if (count === 0) {
    stakeList.innerHTML = `
      <div class="loading-card">
        No staking positions found.
      </div>
    `;
  }

  for (
    let stakeId = 0;
    stakeId < count;
    stakeId++
  ) {
    const stake =
      await stakingContract.getStake(
        account,
        stakeId
      );

    const data = {
      stakeId,

      packageId:
        stake.packageId ??
        stake[0],

      principalNC:
        stake.principalNC ??
        stake[1],

      rewardNC:
        stake.rewardNC ??
        stake[2],

      startTime:
        Number(
          stake.startTime ??
          stake[3]
        ),

      endTime:
        Number(
          stake.endTime ??
          stake[4]
        ),

      claimed:
        stake.claimed ??
        stake[5]
    };

    const now =
      Math.floor(Date.now() / 1000);

    const matured =
      !data.claimed &&
      now >= data.endTime;

    if (!data.claimed) {
      activePrincipal =
        activePrincipal.add(
          data.principalNC
        );

      pendingReward =
        pendingReward.add(
          data.rewardNC
        );

      if (matured) {
        maturedTotal =
          maturedTotal.add(
            data.principalNC
          ).add(
            data.rewardNC
          );
      } else if (
        nearestEndTime === null ||
        data.endTime <
          nearestEndTime
      ) {
        nearestEndTime =
          data.endTime;
      }
    }

    stakeList.appendChild(
      createStakeCard(
        data,
        matured
      )
    );
  }

  el("activePrincipalNc").textContent =
    formatNc(activePrincipal);

  el("pendingRewardNc").textContent =
    formatNc(pendingReward);

  el("maturedTotalNc").textContent =
    formatNc(maturedTotal);

  el("claimedTotalNc").textContent =
    formatNc(claimedTotal);

  el("stakingNcBalance").textContent =
    formatNc(stakingNcBalance);

  el("nextUnlockCountdown").dataset.endTime =
    nearestEndTime
      ? String(nearestEndTime)
      : "";

  updateCountdownDisplay();
}


/* =========================================================
   STAKE CARD
========================================================= */

function createStakeCard(
  data,
  matured
) {
  const card =
    document.createElement("article");

  const status =
    data.claimed
      ? "claimed"
      : matured
        ? "matured"
        : "active";

  card.className =
    `stake-card ${status}`;

  card.dataset.endTime =
    String(data.endTime);

  card.dataset.claimed =
    String(data.claimed);

  const totalNc =
    data.principalNC.add(
      data.rewardNC
    );

  card.innerHTML = `
    <div class="stake-card-header">

      <h3>
        Stake #${data.stakeId}
      </h3>

      <span class="stake-status ${status}">
        ${
          data.claimed
            ? "Claimed"
            : matured
              ? "Matured"
              : "Active"
        }
      </span>

    </div>

    <div class="stake-detail-grid">

      <div class="stake-detail-item">
        <span>Package ID</span>
        <strong>
          #${data.packageId.toString()}
        </strong>
      </div>

      <div class="stake-detail-item">
        <span>Principal</span>
        <strong>
          ${formatNc(data.principalNC)}
        </strong>
      </div>

      <div class="stake-detail-item">
        <span>Reward</span>
        <strong>
          ${formatNc(data.rewardNC)}
        </strong>
      </div>

      <div class="stake-detail-item">
        <span>Total Claim</span>
        <strong>
          ${formatNc(totalNc)}
        </strong>
      </div>

      <div class="stake-detail-item">
        <span>Start Time</span>
        <strong>
          ${formatDate(data.startTime)}
        </strong>
      </div>

      <div class="stake-detail-item">
        <span>End Time</span>
        <strong>
          ${formatDate(data.endTime)}
        </strong>
      </div>

      <div class="stake-detail-item">
        <span>Countdown</span>
        <strong
          class="stake-countdown"
          data-end-time="${data.endTime}"
          data-claimed="${data.claimed}"
        >
          ${
            data.claimed
              ? "-"
              : formatCountdown(
                  data.endTime -
                  Math.floor(
                    Date.now() / 1000
                  )
                )
          }
        </strong>
      </div>

      <div class="stake-detail-item">
        <span>Status</span>
        <strong>
          ${
            data.claimed
              ? "Claim completed"
              : matured
                ? "Ready to claim"
                : "Waiting for maturity"
          }
        </strong>
      </div>

    </div>

    <div class="stake-card-actions">

      <button
        class="btn ${
          matured &&
          !data.claimed
            ? "btn-cyan"
            : "btn-dark"
        }"
        type="button"
        ${
          matured &&
          !data.claimed
            ? ""
            : "disabled"
        }
      >
        ${
          data.claimed
            ? "Already Claimed"
            : matured
              ? "Claim Principal + Reward"
              : "Not Matured"
        }
      </button>

    </div>
  `;

  const button =
    card.querySelector(
      ".stake-card-actions button"
    );

  if (
    button &&
    matured &&
    !data.claimed
  ) {
    button.addEventListener(
      "click",
      () => claimStake(data.stakeId)
    );
  }

  return card;
}


/* =========================================================
   COUNTDOWN
========================================================= */

function updateCountdownDisplay() {
  const now =
    Math.floor(Date.now() / 1000);

  document
    .querySelectorAll(
      ".stake-countdown"
    )
    .forEach((item) => {
      const claimed =
        item.dataset.claimed ===
        "true";

      if (claimed) {
        item.textContent = "-";
        return;
      }

      const endTime =
        Number(
          item.dataset.endTime
        );

      item.textContent =
        formatCountdown(
          endTime - now
        );
    });

  const nextUnlock =
    el("nextUnlockCountdown");

  if (!nextUnlock) return;

  const endTime =
    Number(
      nextUnlock.dataset.endTime
    );

  if (!endTime) {
    nextUnlock.textContent = "-";
    return;
  }

  nextUnlock.textContent =
    formatCountdown(
      endTime - now
    );
}


/* =========================================================
   CLAIM STAKE
========================================================= */

async function claimStake(stakeId) {
  try {
    if (!account) {
      throw new Error(
        "Connect wallet first."
      );
    }

    const paused =
      await stakingContract.claimPaused();

    if (paused) {
      throw new Error(
        "Claiming is currently paused."
      );
    }

    const matured =
      await stakingContract.matured(
        account,
        stakeId
      );

    if (!matured) {
      throw new Error(
        "This stake is not matured yet."
      );
    }

    openTransactionModal(
      "Claim NC",
      "Please confirm the claim transaction in your wallet."
    );

    const tx =
      await stakingContract.claim(
        stakeId
      );

    el("modalMessage").textContent =
      "Claim submitted. Waiting for confirmation...";

    const receipt = await tx.wait();

    showTransactionResult(
      "Claim Successful",
      `NC principal and reward claimed. Tx: ${shortAddress(
        receipt.transactionHash,
        10,
        8
      )}`
    );

    setStatus(
      "Stake claimed successfully.",
      "success"
    );

    await loadAll();

  } catch (error) {
    showTransactionResult(
      "Claim Failed",
      getErrorMessage(error)
    );

    setStatus(
      "Claim failed: " +
      getErrorMessage(error),
      "error"
    );
  }
}


/* =========================================================
   CONTRACT INFORMATION
========================================================= */

async function loadContractInformation() {
  el("packageContractText").textContent =
    shortAddress(
      CONFIG.PACKAGE_ADDRESS
    );

  el("stakingContractText").textContent =
    shortAddress(
      CONFIG.STAKING_ADDRESS
    );

  el("coreContractText").textContent =
    shortAddress(
      CONFIG.CORE_ADDRESS
    );

  el("ncContractText").textContent =
    shortAddress(
      CONFIG.NC_ADDRESS
    );
}

async function copyContractAddress(type) {
  const addresses = {
    package:
      CONFIG.PACKAGE_ADDRESS,

    staking:
      CONFIG.STAKING_ADDRESS,

    core:
      CONFIG.CORE_ADDRESS,

    nc:
      CONFIG.NC_ADDRESS
  };

  const address =
    addresses[type];

  if (!address) return;

  try {
    await navigator.clipboard.writeText(
      address
    );

    setStatus(
      `${type} contract address copied.`,
      "success"
    );

  } catch (error) {
    setStatus(
      "Copy failed: " +
      getErrorMessage(error),
      "error"
    );
  }
}


/* =========================================================
   AUTOMATIC REFRESH
========================================================= */

function startAutomaticRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
  }

  if (countdownTimer) {
    clearInterval(countdownTimer);
  }

  refreshTimer = setInterval(
    () => {
      if (account) {
        loadWalletOverview()
          .catch(console.error);

        updateAllowance()
          .catch(console.error);
      }
    },
    CONFIG.REFRESH_INTERVAL_MS
  );

  countdownTimer = setInterval(
    updateCountdownDisplay,
    CONFIG.COUNTDOWN_INTERVAL_MS
  );
}


/* =========================================================
   EVENTS
========================================================= */

function bindEvents() {
  el("connectBtn")
    ?.addEventListener(
      "click",
      connectWallet
    );

  el("refreshBtn")
    ?.addEventListener(
      "click",
      loadAll
    );

  el("reloadPackagesBtn")
    ?.addEventListener(
      "click",
      loadPackages
    );

  el("refreshStakesBtn")
    ?.addEventListener(
      "click",
      loadStakes
    );

  el("copyReferralBtn")
    ?.addEventListener(
      "click",
      copyReferralLink
    );

  el("approveBtn")
    ?.addEventListener(
      "click",
      approveSelectedPackage
    );

  el("buyBtn")
    ?.addEventListener(
      "click",
      buySelectedPackage
    );

  el("closeModalBtn")
    ?.addEventListener(
      "click",
      closeTransactionModal
    );

  document
    .querySelectorAll(
      "[data-copy-contract]"
    )
    .forEach((button) => {
      button.addEventListener(
        "click",
        () => {
          copyContractAddress(
            button.dataset.copyContract
          );
        }
      );
    });
}


/* =========================================================
   WALLET CHANGE EVENTS
========================================================= */

function bindWalletEvents() {
  const injected =
    getInjectedProvider();

  if (!injected?.on) {
    return;
  }

  injected.on(
    "accountsChanged",
    () => {
      window.location.reload();
    }
  );

  injected.on(
    "chainChanged",
    () => {
      window.location.reload();
    }
  );
}


/* =========================================================
   PAGE INITIALIZATION
========================================================= */

async function initializePage() {
  try {
    applyReferralFromUrl();

    bindEvents();
    bindWalletEvents();

    el("packageContractText").textContent =
      shortAddress(
        CONFIG.PACKAGE_ADDRESS
      );

    el("stakingContractText").textContent =
      shortAddress(
        CONFIG.STAKING_ADDRESS
      );

    el("coreContractText").textContent =
      shortAddress(
        CONFIG.CORE_ADDRESS
      );

    el("ncContractText").textContent =
      shortAddress(
        CONFIG.NC_ADDRESS
      );

    setStatus(
      "Connect your wallet to load packages and staking positions.",
      "info"
    );

  } catch (error) {
    setStatus(
      "Initialization error: " +
      getErrorMessage(error),
      "error"
    );
  }
}

document.addEventListener(
  "DOMContentLoaded",
  initializePage
);
```
