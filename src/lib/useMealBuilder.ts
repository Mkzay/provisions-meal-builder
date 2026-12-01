import { getDefaultMealTypeByHour, getAvailableMains, getAvailableReadyMeals } from "./flow-logic";
import { applyOptimisticLeftover, attachRatingToQueuedLog, getOfflineOutbox, loadCachedCatalogue, newItemId, queueOfflineMutation, replayOfflineMutations, replayTarget, saveCachedCatalogue, saveOfflineOutbox } from "./offline-storage";
import { findBestPairings } from "./pairings";
import { suggestNutrientAwareCombo } from "./nutrient-curation";
import { getClientProfileCached } from "./profile-storage";
import { SEED_CATALOGUE } from "./seed-data";
import { AddSupplyInput, EMPTY_CATALOGUE, Ingredient, SupplyUpdates, KitchenCatalogue, LeftoverDecision, MealLogEntry, MealRating, MealSource, MealType, NutrientTag, PairingResult, RatedMealRecord, ReadyMeal, SavedRecipe } from "./types";
import { canRetryLater, describeFailure, restoreAt, SAVED_ON_DEVICE_MESSAGE, sendJson } from "./api-client";
import { showToast } from "./toast";
import { useEffect, useRef, useState } from "react";
import { useSyncStatus } from "./useSyncStatus";

/** Applies an edit to an item on screen, turning a cleared energy value into "not set". */
function applySupplyUpdates<T extends Ingredient | ReadyMeal>(item: T, updates: SupplyUpdates): T {
  const { kcalPer100g, kcalSource, ...rest } = updates;
  const next = { ...item, ...rest } as T;
  if (kcalPer100g === null) {
    delete next.kcalPer100g;
    delete next.kcalSource;
  } else if (kcalPer100g !== undefined) {
    next.kcalPer100g = kcalPer100g;
    next.kcalSource = kcalSource ?? "Entered by you";
  }
  return next;
}

export type FlowStep = "meal_type" | "ready_meal" | "mode_select" | "manual_pick" | "pairing" | "confirm";

let replayInFlight: Promise<void> | null = null;

/** Shortest gap between two refreshes triggered by coming back to the app. */
const FOREGROUND_SYNC_GAP_MS = 4000;

/**
 * Sends the changes waiting on this device, oldest first. One run at a time, so a
 * reconnect and a tap on "Sync now" never send the same change twice.
 */
function replayOutbox(): Promise<void> {
  if (replayInFlight) return replayInFlight;
  replayInFlight = replayOfflineMutations(getOfflineOutbox(), async (entry) => {
    const target = replayTarget(entry);
    const result = await sendJson(target.url, target.method, target.body);
    if (result.ok) return true;
    if (canRetryLater(result.reason) || result.reason === "auth") return false;
    // The server will never accept this one. Drop it so it cannot block the queue, and say so.
    showToast({ tone: "error", message: "One change saved on this device couldn't be synced and was dropped." });
    return true;
  })
    .then((remaining) => saveOfflineOutbox(remaining))
    .finally(() => { replayInFlight = null; });
  return replayInFlight;
}

export function useMealBuilder(owner: string = "User", nutrientPriorities?: NutrientTag[], savedRecipes?: SavedRecipe[]) {
  const [catalogue, setCatalogue] = useState<KitchenCatalogue>(() => (typeof window === "undefined" ? EMPTY_CATALOGUE : loadCachedCatalogue(owner)));
  const isClientReady = typeof window !== "undefined";
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false), [isAddSupplyOpen, setIsAddSupplyOpen] = useState(false);
  const [mealType, setMealType] = useState<MealType>(() => getDefaultMealTypeByHour(new Date().getHours(), getClientProfileCached(owner)?.mealsPerDay));
  const [currentStep, setCurrentStep] = useState<FlowStep>("meal_type"), [selectedSource, setSelectedSource] = useState<MealSource>("Built");
  const [selectedReadyMeal, setSelectedReadyMeal] = useState<ReadyMeal | undefined>();
  const [selectedMain, setSelectedMain] = useState<Ingredient | undefined>(), [selectedProtein, setSelectedProtein] = useState<Ingredient | undefined>();
  const [selectedSupplementary, setSelectedSupplementary] = useState<Ingredient | undefined>(), [selectedSupplementaries, setSelectedSupplementaries] = useState<Ingredient[]>([]);
  const [pairingResult, setPairingResult] = useState<PairingResult | null>(null);
  const [isLeftoverModalOpen, setIsLeftoverModalOpen] = useState(false), [isLogging, setIsLogging] = useState(false);
  const [ratedHistory, setRatedHistory] = useState<RatedMealRecord[]>([]);
  const [activeLogId, setActiveLogId] = useState<string | undefined>(), [isRatingCardOpen, setIsRatingCardOpen] = useState(false);
  // Set when the meal was saved on this device only; a rating then rides along with it.
  const [queuedLogId, setQueuedLogId] = useState<string | undefined>();

  // True while the screen shows the copy saved on this device because the latest couldn't be loaded.
  const [catalogueLoadFailed, setCatalogueLoadFailed] = useState(false);
  const { isOnline, pendingChanges } = useSyncStatus();

  useEffect(() => {
    fetch("/api/notion/catalogue")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((fresh) => { if (fresh) { setCatalogue(fresh); saveCachedCatalogue(fresh, owner); setCatalogueLoadFailed(false); } })
      // The sync badge says so; a toast as well would repeat it.
      .catch(() => setCatalogueLoadFailed(true));

    fetch("/api/notion/log")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data?.ratings && setRatedHistory(data.ratings))
      .catch(() => { /* Past ratings only tune suggestions; the app works without them. */ });
  }, [owner]);

  // Always the latest refresh, for the reconnect handler below (registered once).
  const refreshAfterSync = useRef<() => void>(() => {});
  useEffect(() => {
    refreshAfterSync.current = () => {
      fetch("/api/notion/catalogue")
        .then((res) => (res.ok ? res.json() : null))
        .then((fresh: KitchenCatalogue | null) => { if (fresh) { setCatalogue(fresh); saveCachedCatalogue(fresh, owner); setCatalogueLoadFailed(false); } })
        .catch(() => { /* Still offline: the badge keeps saying so. */ });
    };
  }, [owner]);

  // Sends what waited on this device, then loads the kitchen as the server now has it.
  const syncNow = (): Promise<void> => replayOutbox().then(() => refreshAfterSync.current());
  const syncNowRef = useRef(syncNow);
  useEffect(() => { syncNowRef.current = syncNow; });

  useEffect(() => {
    // The first run only sends; the catalogue is already loading above.
    void replayOutbox();
    const onReconnect = () => void syncNowRef.current();
    // Back in the app after using another one (or another device): send what waited and
    // reload the kitchen, at most every few seconds so quick app switches stay cheap.
    let lastForegroundSync = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (Date.now() - lastForegroundSync < FOREGROUND_SYNC_GAP_MS) return;
      lastForegroundSync = Date.now();
      void syncNowRef.current();
    };
    window.addEventListener("online", onReconnect);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onReconnect);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const availableReadyMeals = getAvailableReadyMeals(catalogue.readyMeals, mealType);
  const availableMains = getAvailableMains(catalogue.ingredients, mealType);
  const totalAvailableInMealType =
    availableReadyMeals.length +
    catalogue.ingredients.filter((i) => i.available && i.mealTypes.includes(mealType)).length;

  const handleRefreshCatalogue = async () => {
    try {
      const res = await fetch("/api/notion/catalogue");
      if (res.ok) {
        const fresh: KitchenCatalogue = await res.json();
        setCatalogue(fresh);
        saveCachedCatalogue(fresh, owner);
        setCatalogueLoadFailed(false);
        return;
      }
    } catch (e) { console.error("Refresh failed:", e); }
    showToast({ tone: "error", message: "Couldn't refresh your kitchen. Showing what's saved on this device." });
  };

  const handleSeedStarterIngredients = async () => {
    try {
      const res = await fetch("/api/notion/catalogue", { method: "POST" });
      if (res.ok) {
        const fresh: KitchenCatalogue = await res.json();
        setCatalogue(fresh);
        saveCachedCatalogue(fresh, owner);
        return;
      }
    } catch { /* Fall through to the device-only starter kitchen below, which tells the person. */ }
    const fallback: KitchenCatalogue = { ...EMPTY_CATALOGUE, ingredients: SEED_CATALOGUE.ingredients.map((i) => ({ ...i, owner })), readyMeals: [] };
    setCatalogue(fallback);
    saveCachedCatalogue(fallback, owner);
    showToast({ tone: "error", message: "Starter kitchen added on this device only. It couldn't be saved to your account." });
  };

  const handleResetToHome = () => {
    setCurrentStep("meal_type");
    setSelectedReadyMeal(undefined); setSelectedMain(undefined);
    setSelectedProtein(undefined); setSelectedSupplementary(undefined);
    setSelectedSupplementaries([]); setPairingResult(null);
  };

  const handleSelectMealType = (type: MealType) => {
    setMealType(type);
    const readyMeals = getAvailableReadyMeals(catalogue.readyMeals, type);
    setCurrentStep(readyMeals.length > 0 ? "ready_meal" : "mode_select");
  };

  const handleSelectReadyMeal = (readyMeal: ReadyMeal) => {
    setSelectedSource("Ready Meal");
    setSelectedReadyMeal(readyMeal);
    setSelectedMain(undefined);
    setSelectedProtein(undefined);
    setSelectedSupplementary(undefined);
    setCurrentStep("confirm");
  };

  const handleBypassReadyMeal = () => setCurrentStep("mode_select");

  /** Picks a plate for the given meal type and opens it. Returns false when nothing fits. */
  const suggestFor = (type: MealType): boolean => {
    const mains = getAvailableMains(catalogue.ingredients, type);
    if (mains.length === 0) return false;
    const activePriorities = nutrientPriorities || getClientProfileCached(owner)?.nutrientPriorities;
    const combo = suggestNutrientAwareCombo({
      availableMains: mains,
      allIngredients: catalogue.ingredients,
      mealType: type,
      nutrientPriorities: activePriorities,
      ratedHistory,
      savedRecipes,
    });
    if (!combo) return false;

    setSelectedMain(combo.main);
    setPairingResult(combo.pairings);
    setSelectedProtein(combo.protein);
    setSelectedSupplementary(combo.supplementary);
    setSelectedSupplementaries(combo.supplementary ? [combo.supplementary] : []);
    setSelectedSource("Built");
    setSelectedReadyMeal(undefined);
    setCurrentStep("pairing");
    return true;
  };

  const handleSuggestForMe = () => {
    suggestFor(mealType);
  };

  /**
   * One tap from the home screen. Ready food comes first, as everywhere else in the app;
   * otherwise it goes straight to a suggested plate, skipping the two choice screens.
   */
  const handleDecideForMe = (type: MealType) => {
    setMealType(type);
    if (getAvailableReadyMeals(catalogue.readyMeals, type).length > 0) {
      setCurrentStep("ready_meal");
      return;
    }
    if (!suggestFor(type)) setCurrentStep("mode_select");
  };

  const handleCookSavedRecipe = (recipe: SavedRecipe) => {
    const main = catalogue.ingredients.find((i) => i.id === recipe.mainIngredientId);
    if (!main) return;
    const proteinId = recipe.proteinIds?.length ? recipe.proteinIds[0] : recipe.proteinId;
    const prot = proteinId ? catalogue.ingredients.find((i) => i.id === proteinId) : undefined;
    const suppIds = recipe.supplementaryIds?.length ? recipe.supplementaryIds : (recipe.supplementaryId ? [recipe.supplementaryId] : []);
    const supps = suppIds.map((id) => catalogue.ingredients.find((i) => i.id === id)).filter((i): i is Ingredient => !!i);
    const supp = supps[0];
    const basePairings = findBestPairings(main, catalogue.ingredients, mealType);
    setSelectedMain(main);
    setSelectedProtein(prot);
    setSelectedSupplementary(supp);
    setSelectedSupplementaries(supps);
    setPairingResult({
      ...basePairings,
      dishName: recipe.name,
      recommendedProtein: prot,
      recommendedSupplementary: supp,
      recommendedSupplementaries: supps,
    });
    setSelectedSource("Built");
    setSelectedReadyMeal(undefined);
    setCurrentStep("pairing");
  };

  const handleManualPickMode = () => {
    setCurrentStep("manual_pick");
  };

  const handleSelectMain = (main: Ingredient) => {
    setSelectedMain(main);
    const pairings = findBestPairings(main, catalogue.ingredients, mealType);
    setPairingResult(pairings);
    setSelectedProtein(pairings.recommendedProtein);
    setSelectedSupplementary(pairings.recommendedSupplementary);
    setSelectedSupplementaries(pairings.recommendedSupplementary ? [pairings.recommendedSupplementary] : []);
    setSelectedSource("Built");
    setSelectedReadyMeal(undefined);
    setCurrentStep("pairing");
  };

  const handleConfirmCombo = (
    main: Ingredient,
    protein?: Ingredient,
    supplementary?: Ingredient | Ingredient[]
  ) => {
    setSelectedMain(main);
    setSelectedProtein(protein);
    if (Array.isArray(supplementary)) {
      setSelectedSupplementaries(supplementary);
      setSelectedSupplementary(supplementary[0]);
    } else {
      setSelectedSupplementary(supplementary);
      setSelectedSupplementaries(supplementary ? [supplementary] : []);
    }
    setCurrentStep("confirm");
  };

  const handleConfirmAndLog = async () => {
    setIsLogging(true);

    const primarySupp = selectedSupplementaries[0] || selectedSupplementary;
    const allSuppNames = selectedSupplementaries.length > 0
      ? selectedSupplementaries.map((s) => s.name).join(", ")
      : selectedSupplementary?.name;

    const entry: MealLogEntry = {
      date: new Date().toISOString(),
      mealType,
      source: selectedSource,
      mainIngredientId: selectedMain?.id,
      mainIngredient: selectedMain?.name,
      proteinId: selectedProtein?.id,
      protein: selectedProtein?.name,
      supplementaryId: primarySupp?.id,
      supplementary: allSuppNames,
      supplementaryIds: selectedSupplementaries.map((s) => s.id),
      supplementaries: selectedSupplementaries,
      readyMealId: selectedReadyMeal?.id,
      readyMeal: selectedReadyMeal?.name,
      hadLeftovers: false,
      owner,
    };

    // A new meal must not inherit the last meal's log id (ratings attach to it).
    setActiveLogId(undefined);
    setQueuedLogId(undefined);
    const result = await sendJson<{ id?: string }>("/api/notion/log", "POST", entry);
    if (result.ok) {
      if (result.data?.id) setActiveLogId(result.data.id);
    } else if (canRetryLater(result.reason)) {
      setQueuedLogId(queueOfflineMutation("log", entry));
      showToast({ message: SAVED_ON_DEVICE_MESSAGE });
    } else {
      showToast({ tone: "error", message: `This meal wasn't added to your log. ${describeFailure(result.reason)}` });
    }
    setIsLogging(false);
    setIsLeftoverModalOpen(true);
  };

  const handleSubmitLeftoverDecision = async (decision: LeftoverDecision) => {
    const makesReadyMeal = decision.source === "Built" && decision.hadLeftovers;
    const payload = {
      ...decision,
      owner: decision.owner || owner,
      newReadyMealId: makesReadyMeal ? decision.newReadyMealId || newItemId("ready_meal") : undefined,
    };
    const before = catalogue;
    const updated = applyOptimisticLeftover(catalogue, payload);
    setCatalogue(updated);

    const result = await sendJson("/api/notion/leftovers", "POST", payload);
    if (result.ok) return;
    if (canRetryLater(result.reason)) {
      queueOfflineMutation("leftovers", payload);
      showToast({ message: SAVED_ON_DEVICE_MESSAGE });
      return;
    }
    // Put the ready meals back the way they were: the server did not record this.
    setCatalogue((prev) => {
      const reverted = { ...prev, readyMeals: before.readyMeals };
      saveCachedCatalogue(reverted, owner);
      return reverted;
    });
    showToast({ tone: "error", message: `Your leftovers weren't saved. ${describeFailure(result.reason)}` });
  };

  const handleQuickAddStaples = (staples: Ingredient[]) => {
    const nextIngredients = [...catalogue.ingredients];
    const toMarkAvailable: string[] = [];
    const toCreate: Array<{ tempId: string; input: AddSupplyInput }> = [];

    staples.forEach((staple) => {
      const existingIdx = nextIngredients.findIndex((i) => i.name.toLowerCase() === staple.name.toLowerCase());
      if (existingIdx >= 0) {
        if (!nextIngredients[existingIdx].available) toMarkAvailable.push(nextIngredients[existingIdx].id);
        nextIngredients[existingIdx] = { ...nextIngredients[existingIdx], available: true };
      } else {
        const tempId = newItemId("ingredient");
        nextIngredients.push({ ...staple, id: tempId, owner, available: true });
        toCreate.push({
          tempId,
          input: { id: tempId, kind: "ingredient", name: staple.name, role: staple.role, mealTypes: staple.mealTypes, available: true },
        });
      }
    });

    const nextCatalogue = { ...catalogue, ingredients: nextIngredients };
    setCatalogue(nextCatalogue);
    saveCachedCatalogue(nextCatalogue, owner);
    setCurrentStep("meal_type");

    // The drawer writes to the real catalogue, not only to this device.
    const sends: Array<Promise<"saved" | "queued" | "failed">> = [];
    for (const id of toMarkAvailable) {
      sends.push(sendJson("/api/notion/supplies", "PATCH", { id, available: true }).then((r) => (r.ok ? "saved" : "failed")));
    }
    for (const { tempId, input } of toCreate) {
      sends.push(
        sendJson<{ id?: string }>("/api/notion/supplies", "POST", input).then((r) => {
          if (r.ok) {
            const newId = r.data?.id;
            if (newId) {
              setCatalogue((prev) => {
                const updated = { ...prev, ingredients: prev.ingredients.map((i) => (i.id === tempId ? { ...i, id: newId } : i)) };
                saveCachedCatalogue(updated, owner);
                return updated;
              });
            }
            return "saved";
          }
          if (canRetryLater(r.reason)) { queueOfflineMutation("supplies", input); return "queued"; }
          return "failed";
        })
      );
    }
    void Promise.all(sends).then((outcomes) => {
      if (outcomes.includes("failed")) showToast({ tone: "error", message: "Some staples were added on this device only. They couldn't be saved to your account." });
      else if (outcomes.includes("queued")) showToast({ message: SAVED_ON_DEVICE_MESSAGE });
    });
  };

  const handleAddBulkSupplies = async (inputs: AddSupplyInput[]): Promise<Array<{ success: boolean; id?: string }>> => {
    if (!inputs.length) return [];
    let nextCatalogue = { ...catalogue };
    const newIngredients: Ingredient[] = [];
    const newReadyMeals: ReadyMeal[] = [];
    // Each item gets its id here, on the device, and the server keeps it.
    const ids = inputs.map((inp) => inp.id || newItemId(inp.kind));

    inputs.forEach((inp, idx) => {
      const sOwner = inp.owner || owner;
      const isAvail = inp.available !== undefined ? inp.available : true;
      if (inp.kind === "ingredient") {
        newIngredients.push({ id: ids[idx], name: inp.name, mealTypes: inp.mealTypes, role: inp.role || "Main", owner: sOwner, available: isAvail });
      } else {
        newReadyMeals.push({ id: ids[idx], name: inp.name, mealTypes: inp.mealTypes, owner: sOwner, available: isAvail });
      }
    });

    if (newIngredients.length) nextCatalogue = { ...nextCatalogue, ingredients: [...newIngredients, ...nextCatalogue.ingredients] };
    if (newReadyMeals.length) nextCatalogue = { ...nextCatalogue, readyMeals: [...newReadyMeals, ...nextCatalogue.readyMeals] };
    setCatalogue(nextCatalogue);
    saveCachedCatalogue(nextCatalogue, owner);

    let queuedCount = 0;
    const rejectedNames: string[] = [];
    const results = await Promise.all(
      inputs.map(async (inp, idx): Promise<{ success: boolean; id?: string }> => {
        const tempId = ids[idx];
        const supplyInput = { ...inp, id: tempId, owner: inp.owner || owner };
        const result = await sendJson<{ id?: string }>("/api/notion/supplies", "POST", supplyInput);
        if (result.ok && result.data?.id) {
          const newId = result.data.id;
          if (newId === tempId) return { success: true, id: newId };
          setCatalogue((prev) => {
            const updated = {
              ...prev,
              ingredients: prev.ingredients.map((i) => (i.id === tempId ? { ...i, id: newId } : i)),
              readyMeals: prev.readyMeals.map((m) => (m.id === tempId ? { ...m, id: newId } : m)),
            };
            saveCachedCatalogue(updated, owner);
            return updated;
          });
          return { success: true, id: newId };
        }
        if (!result.ok && canRetryLater(result.reason)) {
          queueOfflineMutation("supplies", supplyInput);
          queuedCount += 1;
          return { success: false };
        }
        // Refused for good: take it back out so the pantry does not show something that was never saved.
        rejectedNames.push(inp.name);
        setCatalogue((prev) => {
          const updated = {
            ...prev,
            ingredients: prev.ingredients.filter((i) => i.id !== tempId),
            readyMeals: prev.readyMeals.filter((m) => m.id !== tempId),
          };
          saveCachedCatalogue(updated, owner);
          return updated;
        });
        return { success: false };
      })
    );
    if (rejectedNames.length) {
      const what = rejectedNames.length === 1 ? `${rejectedNames[0]} wasn't` : `${rejectedNames.length} items weren't`;
      showToast({ tone: "error", message: `${what} added to your kitchen. Please try again.` });
    } else if (queuedCount) {
      showToast({ message: SAVED_ON_DEVICE_MESSAGE });
    }
    return results;
  };

  const handleAddSupply = async (input: AddSupplyInput): Promise<{ success: boolean; id?: string }> => {
    const results = await handleAddBulkSupplies([input]);
    return results[0] || { success: false };
  };

  const handleRateMeal = async (rating: MealRating) => {
    setIsRatingCardOpen(false);
    handleResetToHome();

    if (!activeLogId && !queuedLogId) return;

    if (selectedMain && selectedSource === "Built") {
      setRatedHistory((prev) => [
        ...prev,
        { baseName: selectedMain.name, proteinName: selectedProtein?.name || "", rating, owner },
      ]);
    }

    if (!activeLogId) {
      // The meal itself is still waiting on this device: send the rating with it.
      if (queuedLogId && attachRatingToQueuedLog(queuedLogId, rating)) showToast({ message: SAVED_ON_DEVICE_MESSAGE });
      else showToast({ tone: "error", message: "Your rating wasn't saved. The meal it belongs to has already synced." });
      return;
    }

    const body = { id: activeLogId, rating };
    const result = await sendJson("/api/notion/log", "PATCH", body);
    if (result.ok) return;
    if (canRetryLater(result.reason)) {
      queueOfflineMutation("log", body, { method: "PATCH", url: "/api/notion/log" });
      showToast({ message: SAVED_ON_DEVICE_MESSAGE });
      return;
    }
    showToast({ tone: "error", message: `Your rating wasn't saved. ${describeFailure(result.reason)}` });
  };

  const handleSkipRating = () => {
    setIsRatingCardOpen(false);
    handleResetToHome();
  };

  const handleUpdateSupply = async (id: string, kind: "ingredient" | "ready_meal", updates: SupplyUpdates) => {
    const previous = kind === "ingredient" ? catalogue.ingredients.find((i) => i.id === id) : catalogue.readyMeals.find((m) => m.id === id);
    // Built from the latest state, so several edits in a row (Fill in calories) all stick.
    setCatalogue((prev) => {
      const next = {
        ...prev,
        ingredients: kind === "ingredient" ? prev.ingredients.map((i) => (i.id === id ? applySupplyUpdates(i, updates) : i)) : prev.ingredients,
        readyMeals: kind === "ready_meal" ? prev.readyMeals.map((m) => (m.id === id ? applySupplyUpdates(m, updates) : m)) : prev.readyMeals,
      };
      saveCachedCatalogue(next, owner);
      return next;
    });

    const body = { id, ...updates };
    const result = await sendJson("/api/notion/supplies", "PATCH", body);
    if (result.ok || !previous) return;
    if (canRetryLater(result.reason)) {
      // Keep the change on screen and send it when the connection is back.
      queueOfflineMutation("supplies", body, { method: "PATCH", url: "/api/notion/supplies" });
      showToast({ message: SAVED_ON_DEVICE_MESSAGE });
      return;
    }
    // The change did not reach the server, so show what the server still has.
    setCatalogue((prev) => {
      const reverted = {
        ...prev,
        ingredients: kind === "ingredient" ? prev.ingredients.map((i) => (i.id === id ? (previous as Ingredient) : i)) : prev.ingredients,
        readyMeals: kind === "ready_meal" ? prev.readyMeals.map((m) => (m.id === id ? (previous as ReadyMeal) : m)) : prev.readyMeals,
      };
      saveCachedCatalogue(reverted, owner);
      return reverted;
    });
    showToast({ tone: "error", message: `${previous.name} wasn't updated, so the change was undone. ${describeFailure(result.reason)}` });
  };

  const handleToggleAvailability = (id: string, kind: "ingredient" | "ready_meal", available: boolean) =>
    handleUpdateSupply(id, kind, { available });

  const handleDeleteSupply = (id: string, kind: "ingredient" | "ready_meal", name?: string) => {
    const matches = (item: { id: string; name: string }) => item.id === id || (!!name && item.name === name);
    const removedIngredients = kind === "ingredient" ? catalogue.ingredients.map((item, index) => ({ item, index })).filter((e) => matches(e.item)) : [];
    const removedReadyMeals = kind === "ready_meal" ? catalogue.readyMeals.map((item, index) => ({ item, index })).filter((e) => matches(e.item)) : [];
    if (!removedIngredients.length && !removedReadyMeals.length) return;

    const nextCatalogue = {
      ...catalogue,
      ingredients: kind === "ingredient" ? catalogue.ingredients.filter((i) => !matches(i)) : catalogue.ingredients,
      readyMeals: kind === "ready_meal" ? catalogue.readyMeals.filter((m) => !matches(m)) : catalogue.readyMeals,
    };
    setCatalogue(nextCatalogue);
    saveCachedCatalogue(nextCatalogue, owner);

    const putBack = () =>
      setCatalogue((prev) => {
        const restored = {
          ...prev,
          ingredients: restoreAt(prev.ingredients, removedIngredients),
          readyMeals: restoreAt(prev.readyMeals, removedReadyMeals),
        };
        saveCachedCatalogue(restored, owner);
        return restored;
      });

    const label = name || removedIngredients[0]?.item.name || removedReadyMeals[0]?.item.name || "Item";

    // Nothing is deleted on the server until the Undo window closes.
    showToast({
      message: `${label} removed from your kitchen.`,
      actionLabel: "Undo",
      onAction: putBack,
      onExpire: () => {
        const q = new URLSearchParams({ id });
        if (name) q.set("name", name);
        const url = `/api/notion/supplies?${q.toString()}`;
        void sendJson(url, "DELETE", undefined, { keepalive: true }).then((result) => {
          if (result.ok) return;
          if (canRetryLater(result.reason)) {
            queueOfflineMutation("supplies", {}, { method: "DELETE", url });
            showToast({ message: SAVED_ON_DEVICE_MESSAGE });
            return;
          }
          putBack();
          showToast({ tone: "error", message: `${label} wasn't removed, so it's back in your kitchen. ${describeFailure(result.reason)}` });
        });
      },
    });
  };

  return {
    catalogue, isClientReady, syncStatus: { isOnline, pendingChanges, showingDeviceCopy: catalogueLoadFailed }, syncNow, isSettingsOpen, setIsSettingsOpen, isNotificationOpen, setIsNotificationOpen, isAddSupplyOpen, setIsAddSupplyOpen,
    mealType, currentStep, setCurrentStep, selectedSource, selectedReadyMeal, selectedMain, selectedProtein, selectedSupplementary,
    selectedSupplementaries, setSelectedSupplementaries, pairingResult, isLeftoverModalOpen, setIsLeftoverModalOpen, isLogging,
    availableReadyMeals, availableMains, totalAvailableInMealType, handleRefreshCatalogue, handleSeedStarterIngredients,
    handleResetSeedData: handleSeedStarterIngredients, handleResetToHome,
    handleSelectMealType, handleSelectReadyMeal, handleBypassReadyMeal, handleSuggestForMe, handleDecideForMe, handleManualPickMode, handleSelectMain,
    handleConfirmCombo, handleConfirmAndLog, handleSubmitLeftoverDecision, handleQuickAddStaples, handleAddSupply, handleAddBulkSupplies,
    handleToggleAvailability, handleUpdateSupply, handleDeleteSupply, handleCookSavedRecipe, isRatingCardOpen, setIsRatingCardOpen, activeLogId, handleRateMeal, handleSkipRating, ratedHistory,
  };
}
