"use client";

import { AppHeader } from "@/components/AppHeader";
import { AppModals } from "@/components/AppModals";
import { WALKTHROUGH_STORAGE_KEY } from "@/components/AppWalkthroughModal";
import { BottomNavBar, NavTabId } from "@/components/BottomNavBar";
import { CompanionNoteCard } from "@/components/CompanionNoteCard";
import { CulinaryCompanion } from "@/components/CulinaryCompanion";
import { DecideForMeButton } from "@/components/DecideForMeButton";
import { SyncStatusBadge } from "@/components/SyncStatusBadge";
import { EmptyKitchenStarterCard } from "@/components/EmptyKitchenStarterCard";
import { GentleSafetyNet } from "@/components/GentleSafetyNet";
import { ArrowLeft } from "@/components/icons";
import { KitchenSidebar } from "@/components/KitchenSidebar";
import { LeftoverModal } from "@/components/LeftoverModal";
import { MainIngredientGrid } from "@/components/MainIngredientGrid";
import { MealConfirmation } from "@/components/MealConfirmation";
import { MealRatingCard } from "@/components/MealRatingCard";
import { MealTypeSelector } from "@/components/MealTypeSelector";
import { MobileHeader } from "@/components/MobileHeader";
import { ModeSelect } from "@/components/ModeSelect";
import { NotificationModal } from "@/components/NotificationModal";
import { PairingCustomizer } from "@/components/PairingCustomizer";
import { PantryStatCard } from "@/components/PantryStatCard";
import { PersonalHubTab } from "@/components/PersonalHubModal";
import { ProfileOnboardingBanner } from "@/components/ProfileOnboardingBanner";
import { PulsingLogoLoader } from "@/components/PulsingLogoLoader";
import { ReadyMealHero } from "@/components/ReadyMealHero";
import { getAvailableMains, getAvailableReadyMeals, getDefaultMealTypeByHour } from "@/lib/flow-logic";
import { fetchClientProfile, getClientProfileCached, hasProfilePromptBeenDismissed } from "@/lib/profile-storage";
import { getRememberedOwner, rememberOwner } from "@/lib/offline-storage";
import { MealProfile } from "@/lib/types";
import { useMealBuilder } from "@/lib/useMealBuilder";
import { useSavedRecipes } from "@/lib/useSavedRecipes";
import { useNotificationRunner } from "@/lib/useNotificationRunner";
import { AnimatePresence, motion } from "framer-motion";
import { useSession } from "next-auth/react";
import React, { useEffect, useRef, useState } from "react";

const KITCHEN_LOADER = (
  <PulsingLogoLoader label="Opening your kitchen..." sublabel="Checking in-stock ingredients & pantry staples" />
);

export default function MealBuilderAppPage() {
  const { data: session, status } = useSession();
  const owner = session?.user?.ownerName || session?.user?.name || "";
  // Set when the session can't be checked because there's no connection.
  const [offlineOwner, setOfflineOwner] = useState<string | null>(null);

  useEffect(() => {
    if (status === "authenticated" && owner) rememberOwner(owner);
  }, [status, owner]);

  useEffect(() => {
    if (status !== "unauthenticated") return;
    let active = true;
    // "Unauthenticated" also means "couldn't reach the server". Ask again to tell them apart.
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => res.json())
      .then((s) => {
        if (!active) return;
        if (s?.user) window.location.reload();
        else window.location.replace("/login");
      })
      .catch(() => {
        if (!active) return;
        // Offline: open the kitchen saved on this device, if this device has one.
        const remembered = getRememberedOwner();
        if (remembered) setOfflineOwner(remembered);
        else window.location.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [status]);

  useEffect(() => {
    if (!offlineOwner) return;
    // Back online: load again so the session is checked properly.
    const onOnline = () => window.location.reload();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [offlineOwner]);

  // Nothing is read, cached or fetched until we know whose kitchen this is.
  if (status === "authenticated" && owner) return <MealBuilderApp key={owner} owner={owner} />;
  if (offlineOwner) return <MealBuilderApp key={offlineOwner} owner={offlineOwner} />;
  return KITCHEN_LOADER;
}

function MealBuilderApp({ owner }: { owner: string }) {

  const [isPersonalHubOpen, setIsPersonalHubOpen] = useState(false);
  const [personalHubTab, setPersonalHubTab] = useState<PersonalHubTab>("profile");
  const [isFoodIdeasOpen, setIsFoodIdeasOpen] = useState(false);
  const [isInventoryOpen, setIsInventoryOpen] = useState(false);
  const [clientProfile, setClientProfile] = useState<MealProfile | null>(() => getClientProfileCached(owner));
  const [hasProfile, setHasProfile] = useState<boolean | null>(null);
  const [isPromptDismissed] = useState<boolean>(() => hasProfilePromptBeenDismissed());
  const [isWalkthroughOpen, setIsWalkthroughOpen] = useState(() => {
    try {
      return !localStorage.getItem(WALKTHROUGH_STORAGE_KEY);
    } catch {
      return false;
    }
  });
  const [activeNavTab, setActiveNavTab] = useState<NavTabId>("builder");
  // The one scrolling area of the app (see the locked shell below).
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchClientProfile(owner).then((p) => {
      setClientProfile(p);
      setHasProfile(!!p);
    });
  }, [owner]);

  const handleOpenPersonalHub = (tab: PersonalHubTab = "profile") => {
    setPersonalHubTab(tab);
    setIsPersonalHubOpen(true);
  };

  const {
    savedRecipes, isOpen: isSavedRecipesOpen, openSavedRecipes, closeSavedRecipes,
    createRecipe, updateRecipe, deleteRecipe,
  } = useSavedRecipes();

  const {
    catalogue, isClientReady, syncStatus, syncNow, isNotificationOpen, setIsNotificationOpen,
    isAddSupplyOpen, setIsAddSupplyOpen, mealType, currentStep, setCurrentStep,
    selectedSource, selectedReadyMeal, selectedMain, selectedProtein,
    selectedSupplementary, selectedSupplementaries, pairingResult,
    isLeftoverModalOpen, setIsLeftoverModalOpen, isLogging,
    availableReadyMeals, availableMains, totalAvailableInMealType,
    handleSeedStarterIngredients, handleResetToHome,
    handleSelectMealType, handleSelectReadyMeal, handleBypassReadyMeal,
    handleSuggestForMe, handleDecideForMe, handleManualPickMode, handleSelectMain,
    handleConfirmCombo, handleConfirmAndLog, handleSubmitLeftoverDecision,
    handleQuickAddStaples, handleAddSupply, handleAddBulkSupplies,
    handleToggleAvailability, handleUpdateSupply, handleDeleteSupply, handleCookSavedRecipe,
    isRatingCardOpen, setIsRatingCardOpen, handleRateMeal, handleSkipRating,
  } = useMealBuilder(owner, undefined, savedRecipes);

  const missingIngredientNames = catalogue.ingredients.filter((i) => !i.available).map((i) => i.name);

  // The meal that fits the time of day, offered as a one-tap shortcut on the home screen.
  const mealTypeNow = getDefaultMealTypeByHour(new Date().getHours(), clientProfile?.mealsPerDay);
  const readyNow = getAvailableReadyMeals(catalogue.readyMeals, mealTypeNow).length;
  const canDecideNow = readyNow > 0 || getAvailableMains(catalogue.ingredients, mealTypeNow).length > 0;
  useNotificationRunner(owner, missingIngredientNames);

  const handleSelectNavTab = (tab: NavTabId) => {
    setActiveNavTab(tab);
    if (tab === "builder") {
      // Never throw away a meal in progress: "Back to meal selection" is the way to start over.
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      scrollRef.current?.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    } else if (tab === "recipes") {
      openSavedRecipes();
    } else if (tab === "pantry") {
      setIsInventoryOpen(true);
    } else if (tab === "hub") {
      handleOpenPersonalHub("profile");
    }
  };

  if (!isClientReady) {
    return KITCHEN_LOADER;
  }

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden">
      {/* Contextual Mobile Header */}
      <MobileHeader
        owner={owner}
        mealType={mealType}
        onOpenNotification={() => setIsNotificationOpen(true)}
        onOpenWalkthrough={() => setIsWalkthroughOpen(true)}
      />

      <div ref={scrollRef} className="app-scroll flex-1 min-h-0 overflow-y-auto">
      <div className="w-full max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 py-3 sm:py-6">
        {/* Desktop Header */}
        <div className="hidden sm:block">
          <AppHeader
            owner={owner}
            isCachedFallback={catalogue.isCachedFallback}
            onResetToHome={handleResetToHome}
            onOpenNotifications={() => setIsNotificationOpen(true)}
            onOpenAddSupply={() => setIsAddSupplyOpen(true)}
            onOpenSavedRecipes={openSavedRecipes}
            onOpenPersonalHub={handleOpenPersonalHub}
            onOpenWalkthrough={() => setIsWalkthroughOpen(true)}
          />
        </div>

        <SyncStatusBadge {...syncStatus} onSyncNow={syncNow} />

        {currentStep === "meal_type" && !hasProfile && !isPromptDismissed && (
          <ProfileOnboardingBanner owner={owner} onOpenProfile={() => handleOpenPersonalHub("profile")} />
        )}

        {currentStep === "meal_type" && (
          <div className="lg:hidden mb-6 sm:mb-8 pb-6 sm:pb-8 border-b-2 border-stone-900/10 dark:border-stone-800">
            <PantryStatCard
              readyMealsCount={availableReadyMeals.length}
              ingredientsCount={catalogue.ingredients.filter((i) => i.available).length}
              isCachedFallback={catalogue.isCachedFallback}
              onOpenAddSupply={() => setIsAddSupplyOpen(true)}
              onOpenInventory={() => setIsInventoryOpen(true)}
              mealsPerDay={clientProfile?.mealsPerDay}
            />
          </div>
        )}

        <div className="flex flex-col gap-6 mt-2 lg:grid lg:items-start lg:grid-cols-[18rem_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)_19rem] xl:gap-8 2xl:grid-cols-[21rem_minmax(0,1fr)_23rem]">
          <div className="hidden lg:block min-w-0">
            <KitchenSidebar
              readyMeals={catalogue.readyMeals}
              ingredients={catalogue.ingredients}
              currentMealType={mealType}
              isCachedFallback={catalogue.isCachedFallback}
              onSelectReadyMeal={handleSelectReadyMeal}
              onOpenAddSupply={() => setIsAddSupplyOpen(true)}
              onOpenStaples={() => setIsAddSupplyOpen(true)}
              onOpenFoodIdeas={() => setIsFoodIdeasOpen(true)}
              onOpenInventory={() => setIsInventoryOpen(true)}
              onOpenSavedRecipes={openSavedRecipes}
              savedRecipesCount={savedRecipes.length}
              mealsPerDay={clientProfile?.mealsPerDay}
            />
          </div>

          <main className="w-full min-w-0">
            <div className="block xl:hidden mb-4">
              <CompanionNoteCard mealType={mealType} owner={owner} isDismissible={true} />
            </div>

            {currentStep !== "meal_type" && (
              <div className="mb-4">
                <button
                  onClick={handleResetToHome}
                  className="min-h-11 inline-flex items-center gap-1.5 text-xs font-black text-stone-900 dark:text-stone-100 bg-white dark:bg-stone-800 border-2 border-stone-900 dark:border-stone-700 px-3.5 py-2 rounded-xl shadow-brutal-xs dark:shadow-brutal-dark-sm hover:shadow-none hover:translate-x-0.5 hover:translate-y-0.5 active:shadow-none transition-all"
                  aria-label="Back to meal selection"
                >
                  <ArrowLeft size={15} weight="bold" />
                  <span>Back to Meal Selection ({mealType})</span>
                </button>
              </div>
            )}

            <AnimatePresence mode="wait">
              {totalAvailableInMealType === 0 && currentStep !== "meal_type" ? (
                <motion.div key="empty-safety" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                  <GentleSafetyNet owner={owner} onQuickAddStaples={handleQuickAddStaples} />
                </motion.div>
              ) : currentStep === "meal_type" ? (
                <motion.div key="step-meal-type" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                  {catalogue.ingredients.length === 0 && (
                    <EmptyKitchenStarterCard
                      onSeedStarterIngredients={handleSeedStarterIngredients}
                      onOpenAddSupply={() => setIsAddSupplyOpen(true)}
                    />
                  )}
                  {canDecideNow && (
                    <DecideForMeButton mealType={mealTypeNow} hasReadyFood={readyNow > 0} onDecide={handleDecideForMe} />
                  )}
                  <MealTypeSelector selectedType={mealType} onSelect={handleSelectMealType} mealsPerDay={clientProfile?.mealsPerDay} />
                </motion.div>
              ) : currentStep === "ready_meal" ? (
                <motion.div key="step-ready-meal" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                  <ReadyMealHero readyMeals={availableReadyMeals} mealType={mealType} onSelectReadyMeal={handleSelectReadyMeal} onBypassToBuild={handleBypassReadyMeal} />
                </motion.div>
              ) : currentStep === "mode_select" ? (
                <motion.div key="step-mode-select" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                  <ModeSelect
                    onSuggestForMe={handleSuggestForMe}
                    onManualPick={handleManualPickMode}
                    availableMainsCount={availableMains.length}
                  />
                </motion.div>
              ) : currentStep === "manual_pick" ? (
                <motion.div
                  key="step-manual-pick"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                >
                  <MainIngredientGrid
                    mains={availableMains}
                    onSelectMain={handleSelectMain}
                    onBack={() => setCurrentStep("mode_select")}
                  />
                </motion.div>
              ) : currentStep === "pairing" && selectedMain && pairingResult ? (
                <motion.div
                  key="step-pairing"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                >
                  <PairingCustomizer
                    selectedMain={selectedMain}
                    mealType={mealType}
                    pairingResult={pairingResult}
                    onChangeMain={() => setCurrentStep("manual_pick")}
                    onConfirmCombo={handleConfirmCombo}
                    onQuickRestockUpgrade={(name, role) => {
                      handleAddSupply({
                        name,
                        kind: "ingredient",
                        role,
                        mealTypes: [mealType],
                      });
                    }}
                  />
                </motion.div>
              ) : currentStep === "confirm" ? (
                <motion.div
                  key="step-confirm"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                >
                  <MealConfirmation
                    mealType={mealType}
                    source={selectedSource}
                    readyMeal={selectedReadyMeal}
                    mainIngredient={selectedMain}
                    protein={selectedProtein}
                    supplementary={selectedSupplementary}
                    supplementaries={selectedSupplementaries}
                    onConfirmAndLog={handleConfirmAndLog}
                    onBack={() => {
                      if (selectedSource === "Ready Meal") {
                        setCurrentStep("ready_meal");
                      } else {
                        setCurrentStep("pairing");
                      }
                    }}
                    isLogging={isLogging}
                    owner={owner}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </main>

          {/* Right Desktop Companion: Live Plate & Culinary Notes */}
          <div className="hidden xl:block min-w-0 xl:sticky xl:top-6">
            <CulinaryCompanion
              mealType={mealType}
              source={selectedSource}
              readyMeal={selectedReadyMeal}
              mainIngredient={selectedMain}
              protein={selectedProtein}
              supplementary={selectedSupplementary}
              supplementaries={selectedSupplementaries}
              missingUpgrade={pairingResult?.missingUpgrades?.[0]}
              owner={owner}
            />
          </div>
        </div>
      </div>
      </div>

      {/* Post-Meal Leftover Modal */}
      <LeftoverModal
        isOpen={isLeftoverModalOpen}
        mealType={mealType}
        source={selectedSource}
        readyMealId={selectedReadyMeal?.id}
        readyMealName={selectedReadyMeal?.name}
        mainIngredient={selectedMain?.name}
        protein={selectedProtein?.name}
        supplementary={selectedSupplementary?.name}
        owner={owner}
        onSubmitDecision={(decision) => {
          handleSubmitLeftoverDecision(decision);
          setIsLeftoverModalOpen(false);
          setIsRatingCardOpen(true);
        }}
        onClose={() => {
          setIsLeftoverModalOpen(false);
          setIsRatingCardOpen(true);
        }}
      />

      {/* Post-Meal 1-Tap Rating Card */}
      <MealRatingCard
        isOpen={isRatingCardOpen}
        mealName={
          selectedSource === "Ready Meal"
            ? selectedReadyMeal?.name
            : [selectedMain?.name, selectedProtein?.name].filter(Boolean).join(" + ")
        }
        onRate={handleRateMeal}
        onSkip={handleSkipRating}
      />

      <NotificationModal isOpen={isNotificationOpen} onClose={() => setIsNotificationOpen(false)} owner={owner} />

      <AppModals
        owner={owner}
        catalogue={catalogue}
        isAddSupplyOpen={isAddSupplyOpen}
        onCloseAddSupply={() => setIsAddSupplyOpen(false)}
        onAddSupply={handleAddSupply}
        onAddBulkSupplies={handleAddBulkSupplies}
        isFoodIdeasOpen={isFoodIdeasOpen}
        onCloseFoodIdeas={() => setIsFoodIdeasOpen(false)}
        onOpenFoodIdeas={() => setIsFoodIdeasOpen(true)}
        isInventoryOpen={isInventoryOpen}
        onCloseInventory={() => {
          setIsInventoryOpen(false);
          setActiveNavTab("builder");
        }}
        onOpenAddSupply={() => setIsAddSupplyOpen(true)}
        onSeedStarterIngredients={handleSeedStarterIngredients}
        onToggleAvailability={handleToggleAvailability}
        onUpdateSupply={handleUpdateSupply}
        onDeleteSupply={handleDeleteSupply}
        isPersonalHubOpen={isPersonalHubOpen}
        personalHubTab={personalHubTab}
        onClosePersonalHub={() => {
          setIsPersonalHubOpen(false);
          setActiveNavTab("builder");
        }}
        onProfileSaved={() => {
          setHasProfile(true);
          fetchClientProfile(owner).then((p) => setClientProfile(p));
        }}
        isWalkthroughOpen={isWalkthroughOpen}
        onCloseWalkthrough={() => setIsWalkthroughOpen(false)}
        isSavedRecipesOpen={isSavedRecipesOpen}
        onCloseSavedRecipes={() => {
          closeSavedRecipes();
          setActiveNavTab("builder");
        }}
        savedRecipes={savedRecipes}
        onCreateRecipe={createRecipe}
        onUpdateRecipe={updateRecipe}
        onDeleteRecipe={deleteRecipe}
        onCookRecipe={handleCookSavedRecipe}
      />

      {/* Sticky Mobile Bottom Navigation Bar */}
      <BottomNavBar
        activeTab={activeNavTab}
        onSelectTab={handleSelectNavTab}
        savedRecipesCount={savedRecipes.length}
      />
    </div>
  );
}
