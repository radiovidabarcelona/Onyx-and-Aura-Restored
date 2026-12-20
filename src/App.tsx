import { useState, useCallback, useEffect, useRef } from 'react';
import { AlertTriangle, ArrowLeft, X } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { PortfolioGallery } from './components/PortfolioGallery';
import { LightboxModal } from './components/LightboxModal';
import { BookingModal } from './components/BookingModal';
import { CheckoutModal } from './components/CheckoutModal';
import { ChatDrawer } from './components/ChatDrawer';
import { ReputationLedger } from './components/ReputationLedger';
import { InstagramSyncSection } from './components/InstagramSyncSection';
import { CryptoCloudPanel } from './components/CryptoCloudPanel';
import { AdminAnalyticsDashboard } from './components/AdminAnalyticsDashboard';
import { ArtistsView } from './components/ArtistsView';
import { MoreHubView } from './components/MoreHubView';
import { ToastNotification } from './components/ToastNotification';
import { FriendModerationSection, ModerationCase } from './components/FriendModerationSection';
import { AndroidPermissionsModal } from './components/AndroidPermissionsModal';
import { AndroidExperienceView } from './components/AndroidExperienceView';
import { AndroidBottomNav } from './components/AndroidBottomNav';
import { ClientLocationMap } from './components/ClientLocationMap';
import { SponsoredAdsBanner } from './components/SponsoredAdsBanner';
import { AdCampaignManagerModal } from './components/AdCampaignManagerModal';
import { ClientAppointmentsModal } from './components/ClientAppointmentsModal';
import { PasskeyAuthModal } from './components/PasskeyAuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';

import { DEMO_CLIENT_PROFILE, getRelativeDateISO } from './data/initialData';

import { ClientAnchorPoint, PortfolioItem } from './types';
import { createId } from './domain/ids';
import { HydratedSalonData } from './domain/storage';
import { formatAppMessage } from './i18n/messages';
import { getEditorialLabels } from './i18n/uiLabels';

import { blockchainLedger } from './simulation/cryptoLedger';
import { reminderService } from './services/reminderService';
import { useAppChrome, UseAppChromeReturn } from './hooks/useAppChrome';
import { useAppShell } from './hooks/useAppShell';
import { useBookingFlow } from './hooks/useBookingFlow';
import { useChatConcierge } from './hooks/useChatConcierge';
import { useCryptoSwarm } from './hooks/useCryptoSwarm';
import { usePortfolioGallery } from './hooks/usePortfolioGallery';
import { useSponsoredAds } from './hooks/useSponsoredAds';
import { useSalonBootstrap } from './hooks/useSalonBootstrap';
import { useIdentitySession } from './hooks/useIdentitySession';

type SalonBootstrapApi = ReturnType<typeof useSalonBootstrap>;

interface SalonAppProps {
  initialData: HydratedSalonData;
  bootstrap: SalonBootstrapApi;
  chrome: UseAppChromeReturn;
  onReportError: (msg: string) => void;
}

const SECONDARY_MORE_TABS = new Set([
  'instagram',
  'cryptocloud',
  'ledger',
  'analytics',
  'moderation',
]);

function SalonApp({ initialData, bootstrap, chrome, onReportError }: SalonAppProps) {
  const { currentLanguage, setCurrentLanguage, t, theme, styleTheme, handleSelectStyleTheme } =
    chrome;
  const labels = getEditorialLabels(currentLanguage);

  const shell = useAppShell({
    initialRole: initialData.identitySession.authenticated
      ? initialData.identitySession.role
      : 'client',
  });

  const swarm = useCryptoSwarm();

  const identity = useIdentitySession({
    language: currentLanguage,
    initialPasskeys: initialData.passkeys,
    initialSession: initialData.identitySession,
    externalRevision: bootstrap.externalRevision,
    onRoleSynced: shell.setUserRole,
    onPersistPasskeys: bootstrap.persistPasskeys,
    onPersistSession: bootstrap.persistIdentitySession,
    onNotify: (title, message) => {
      shell.pushToast({
        id: createId('toast-id'),
        type: 'push',
        title,
        message,
        timestamp: new Date().toLocaleTimeString(),
        phoneOrTarget: 'Passkey Security',
      });
    },
  });

  const booking = useBookingFlow({
    artists: bootstrap.artists,
    language: currentLanguage,
    initialBookingOpen: shell.deepLinkAction === 'book',
    initialAppointments: initialData.appointments,
    externalRevision: bootstrap.externalRevision,
    onNotifyToast: shell.pushToast,
    onBroadcastToSwarm: swarm.broadcastBlock,
    onPersistAppointments: bootstrap.persistAppointments,
  });

  const reconciledReturnRef = useRef<string | null>(null);
  const { reconcileHostedCheckoutReturn } = booking;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const intentId = params.get('intent_id');
    if (!intentId || reconciledReturnRef.current === intentId) return;
    reconciledReturnRef.current = intentId;

    void reconcileHostedCheckoutReturn(intentId).finally(() => {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('checkout_status');
      cleanUrl.searchParams.delete('intent_id');
      cleanUrl.searchParams.delete('booking_ref');
      window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
    });
  }, [reconcileHostedCheckoutReturn]);

  const chat = useChatConcierge({
    userRole: shell.userRole,
    artists: bootstrap.artists,
    initialMessages: initialData.chats,
    externalRevision: bootstrap.externalRevision,
    onBroadcastToSwarm: swarm.broadcastBlock,
    onPersistChats: bootstrap.persistChats,
  });

  const portfolio = usePortfolioGallery({
    initialItems: initialData.portfolio,
    initialLikedIds: initialData.likedIds,
    initialSavedIds: initialData.savedIds,
    externalRevision: bootstrap.externalRevision,
    onSyncPostToSwarm: (newLook, igPostId) => {
      swarm.broadcastBlock('INSTAGRAM_PORTFOLIO_SYNC', {
        lookId: newLook.id,
        igPostId,
        artistId: newLook.artistId,
      });
    },
    onNotify: (title, message) => {
      shell.pushToast({
        id: createId('toast-ig'),
        type: 'push',
        title,
        message,
        timestamp: new Date().toLocaleTimeString(),
        phoneOrTarget: 'Client Device',
      });
    },
    onPersistPortfolio: bootstrap.persistPortfolio,
    onPersistLikes: bootstrap.persistLikesAndPortfolio,
    onPersistSaves: bootstrap.persistSaves,
  });

  const adsEngine = useSponsoredAds({
    initialAds: initialData.ads,
    externalRevision: bootstrap.externalRevision,
    onBroadcastToSwarm: swarm.broadcastBlock,
    onPersistAds: bootstrap.persistAds,
  });

  const [userFlaggedCases, setUserFlaggedCases] = useState<ModerationCase[]>([]);
  const handleFlagPortfolioToJury = useCallback(
    (item: PortfolioItem) => {
      const caseId = `flag-${item.id}`;
      setUserFlaggedCases((prev) => {
        if (prev.some((c) => c.id === caseId)) return prev;
        const newCase: ModerationCase = {
          id: caseId,
          artworkTitle: item.title,
          authorName: item.artistName,
          authorAvatar: item.artistAvatar,
          artworkImage: item.image,
          reportReason: `Community review requested for "${item.category}" catalog entry.`,
          reportCategory: 'ai_suspicion',
          friendVotesFor: 0,
          friendVotesAgainst: 0,
          requiredQuorum: 3,
          status: 'pending',
        };
        return [newCase, ...prev];
      });
      shell.setActiveTab('moderation');
    },
    [shell]
  );

  const handleAddReview = async (
    reviewData: Parameters<typeof blockchainLedger.createVerifiedReviewBlock>[0]
  ) => {
    try {
      const newReview = await blockchainLedger.createVerifiedReviewBlock(reviewData);
      await bootstrap.saveReviewAndUpdateArtistRating(newReview);
      swarm.broadcastBlock('NEW_BLOCKCHAIN_REVIEW', {
        reviewId: newReview.id,
        artistId: newReview.artistId,
        blockHash: newReview.blockHash,
      });
    } catch (err) {
      onReportError(
        err instanceof Error
          ? err.message
          : formatAppMessage('app.review_save_error', {}, currentLanguage)
      );
    }
  };

  const handleUpdateAnchorPoint = (updatedPoint: ClientAnchorPoint) => {
    void bootstrap.updateAnchorPoint(updatedPoint).catch((err) => {
      onReportError(
        err instanceof Error
          ? err.message
          : formatAppMessage('app.anchor_save_error', {}, currentLanguage)
      );
    });
  };

  const handleAddAnchorPoint = async (
    newPoint: Omit<ClientAnchorPoint, 'id' | 'origin'> & { id?: string }
  ) => {
    try {
      return await bootstrap.addAnchorPoint(newPoint);
    } catch (err) {
      onReportError(
        err instanceof Error
          ? err.message
          : formatAppMessage('app.anchor_add_error', {}, currentLanguage)
      );
      return undefined;
    }
  };

  const handleRemoveAnchorPoint = async (anchorId: string) => {
    try {
      await bootstrap.removeAnchorPoint(anchorId);
    } catch (err) {
      onReportError(
        err instanceof Error
          ? err.message
          : formatAppMessage('app.anchor_remove_error', {}, currentLanguage)
      );
    }
  };

  const handleUpdateMasterSalon = (
    artistId: string,
    salonName: string,
    salonAddress: string,
    lat: number,
    lng: number
  ) => {
    void bootstrap.updateMasterSalon(artistId, salonName, salonAddress, lat, lng).catch((err) => {
      onReportError(
        err instanceof Error
          ? err.message
          : formatAppMessage('app.salon_save_error', {}, currentLanguage)
      );
    });
  };

  const handleResetDemoData = (options: { preserveIdentity: boolean }) => {
    void bootstrap
      .resetAllToSeed(options)
      .then(() => {
        shell.pushToast({
          id: createId('toast-reset'),
          type: 'push',
          title: formatAppMessage('app.reset_toast_title', {}, currentLanguage),
          message: formatAppMessage(
            options.preserveIdentity ? 'app.reset_keep_identity' : 'app.reset_clear_all',
            {},
            currentLanguage
          ),
          timestamp: new Date().toLocaleTimeString(),
          phoneOrTarget: 'IndexedDB',
        });
      })
      .catch((err) => {
        onReportError(
          err instanceof Error
            ? err.message
            : formatAppMessage('app.reset_error', {}, currentLanguage)
        );
      });
  };

  const hasHealthIssue = bootstrap.storageHealth !== 'ok' || bootstrap.storageWarnings.length > 0;
  const isSecondaryMoreTab = SECONDARY_MORE_TABS.has(shell.activeTab);

  return (
    <div className="min-h-screen flex flex-col text-[var(--text)] transition-colors duration-200">
      <Navbar
        activeTab={shell.activeTab}
        setActiveTab={shell.setActiveTab}
        onOpenBooking={() => {
          booking.setBookingArtistTarget(null);
          booking.setBookingLookTarget(null);
          booking.setIsBookingModalOpen(true);
        }}
        currentLanguage={currentLanguage}
        styleTheme={styleTheme}
        onSelectStyleTheme={handleSelectStyleTheme}
      />

      {hasHealthIssue && (
        <div role="status" className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-4">
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-3 text-xs text-[var(--text)] flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium">
                  {bootstrap.storageHealth === 'memory_only'
                    ? labels.storageMemoryOnly
                    : bootstrap.storageHealth === 'degraded'
                      ? labels.storageDegraded
                      : labels.storageRecovered}
                </p>
                {bootstrap.storageWarnings.slice(0, 3).map((warn, idx) => (
                  <p key={idx} className="text-[11px] text-[var(--text-secondary)]">
                    {warn}
                  </p>
                ))}
                {bootstrap.quarantineKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void bootstrap
                        .exportQuarantinedJson()
                        .then((dump) => {
                          const blob = new Blob([JSON.stringify(dump, null, 2)], {
                            type: 'application/json',
                          });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `nailix-quarantine-${Date.now()}.json`;
                          document.body.appendChild(a);
                          a.click();
                          document.body.removeChild(a);
                          URL.revokeObjectURL(url);
                        })
                        .catch(() => undefined);
                    }}
                    className="inline-flex items-center gap-1 mt-1 text-[11px] font-medium underline underline-offset-4 text-[var(--text)] hover:text-[var(--accent)] cursor-pointer"
                  >
                    {labels.storageQuarantineBtn}
                  </button>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={bootstrap.dismissWarnings}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer shrink-0"
              aria-label="Dismiss storage notice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 pb-20 md:pb-12">
        {isSecondaryMoreTab && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
            <button
              type="button"
              onClick={() => shell.setActiveTab('more')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text)] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{labels.moreBack}</span>
            </button>
          </div>
        )}

        {shell.activeTab === 'explore' && (
          <>
            <HeroSection
              onExploreClick={() => {
                const el = document.getElementById('portfolio-section');
                el?.scrollIntoView({ behavior: 'smooth' });
              }}
              onBookClick={() => {
                booking.setBookingArtistTarget(null);
                booking.setBookingLookTarget(null);
                booking.setIsBookingModalOpen(true);
              }}
              currentLanguage={currentLanguage}
            />

            <div id="portfolio-section">
              <ErrorBoundary level="section" sectionName="Portfolio Gallery" theme={theme}>
                <PortfolioGallery
                  items={portfolio.items}
                  onSelectItem={portfolio.openLightbox}
                  onBookItem={booking.handleStartBookingWithLook}
                  likedIds={portfolio.likedIds}
                  onToggleLike={portfolio.handleToggleLike}
                  savedIds={portfolio.savedIds}
                  onToggleSave={portfolio.handleToggleSave}
                  onFlagToJury={handleFlagPortfolioToJury}
                  currentLanguage={currentLanguage}
                />
              </ErrorBoundary>
            </div>

            <SponsoredAdsBanner
              ads={adsEngine.ads}
              userRole={shell.userRole}
              onOpenAdManager={adsEngine.openAdManager}
              onTrackAdEvent={adsEngine.trackAdEvent}
              theme={theme}
              currentLanguage={currentLanguage}
              t={t}
            />
          </>
        )}

        {shell.activeTab === 'map' && (
          <ErrorBoundary level="section" sectionName="Studio Map" theme={theme}>
            <ClientLocationMap
              artists={bootstrap.artists}
              anchorPoints={bootstrap.anchorPoints}
              onUpdateAnchorPoint={handleUpdateAnchorPoint}
              onAddAnchorPoint={handleAddAnchorPoint}
              onRemoveAnchorPoint={handleRemoveAnchorPoint}
              onSelectArtistToBook={booking.handleStartBookingWithArtist}
              onOpenChatWithArtist={chat.openChat}
              userRole={shell.userRole}
              onUpdateMasterSalon={handleUpdateMasterSalon}
              theme={theme}
              language={currentLanguage}
              t={t}
            />
          </ErrorBoundary>
        )}

        {shell.activeTab === 'artists' && (
          <ErrorBoundary level="section" sectionName="Artists" theme={theme}>
            <ArtistsView
              artists={bootstrap.artists}
              onSelectArtistToBook={booking.handleStartBookingWithArtist}
              onOpenChatWithArtist={chat.openChat}
              currentLanguage={currentLanguage}
            />
          </ErrorBoundary>
        )}

        {shell.activeTab === 'android' && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
            <ErrorBoundary level="section" sectionName="AR Try-On" theme={theme}>
              <AndroidExperienceView
                onOpenBookingModal={() => booking.setIsBookingModalOpen(true)}
                theme={theme}
                t={t}
              />
            </ErrorBoundary>
          </div>
        )}

        {shell.activeTab === 'more' && (
          <MoreHubView
            currentLanguage={currentLanguage}
            onSelectLanguage={setCurrentLanguage}
            theme={theme}
            styleTheme={styleTheme}
            onSelectStyleTheme={handleSelectStyleTheme}
            userRole={shell.userRole}
            onSelectRole={shell.setUserRole}
            identitySession={identity.session}
            appointmentsCount={booking.appointments.length}
            unreadChatCount={chat.unreadChatCount}
            pendingOutboxCount={bootstrap.pendingOutboxCount}
            onOpenAppointments={() => booking.setIsAppointmentsModalOpen(true)}
            onOpenPasskeyAuth={identity.openAuthModal}
            onOpenChat={chat.openChat}
            onOpenAdManager={adsEngine.openAdManager}
            onOpenPermissions={() => shell.setIsPermissionsModalOpen(true)}
            onNavigateTab={shell.setActiveTab}
          />
        )}

        {shell.activeTab === 'moderation' && (
          <ErrorBoundary level="section" sectionName="Community Jury" theme={theme}>
            <FriendModerationSection t={t} flaggedCases={userFlaggedCases} />
          </ErrorBoundary>
        )}

        {shell.activeTab === 'ledger' && (
          <ErrorBoundary level="section" sectionName="Reviews & Audit" theme={theme}>
            <ReputationLedger
              reviews={bootstrap.reviews}
              artists={bootstrap.artists}
              session={identity.session}
              language={currentLanguage}
              onAddReview={(rev) => {
                void handleAddReview(rev);
              }}
            />
          </ErrorBoundary>
        )}

        {shell.activeTab === 'instagram' && (
          <ErrorBoundary level="section" sectionName="Studio Upload & Instagram" theme={theme}>
            <InstagramSyncSection
              artists={bootstrap.artists}
              onImportPost={portfolio.handleImportInstagramPost}
              onPublishStudioLook={portfolio.handlePublishStudioLook}
            />
          </ErrorBoundary>
        )}

        {shell.activeTab === 'cryptocloud' && (
          <ErrorBoundary level="section" sectionName="Backup Vault & Sync" theme={theme}>
            <CryptoCloudPanel
              swarmState={swarm.swarmState}
              peers={swarm.peers}
              wsStatus={swarm.wsStatus}
              wsRttMs={swarm.wsRttMs}
              onTriggerBackup={(passphrase) => {
                void swarm
                  .handleExportCryptoCloudBackup(
                    {
                      appointments: booking.appointments,
                      reviews: bootstrap.reviews,
                      portfolio: portfolio.items,
                      chats: chat.chatMessages,
                    },
                    passphrase
                  )
                  .catch((err) => {
                    onReportError(err instanceof Error ? err.message : 'Backup export failed.');
                  });
              }}
              onRestoreVaultBackup={async (rawJson, passphrase) => {
                const payload = await swarm.handleRestoreVaultBackup(rawJson, passphrase);
                await bootstrap.persistAppointments(payload.appointments, 'VAULT_RESTORED');
                await bootstrap.persistPortfolio(payload.portfolio, 'VAULT_RESTORED');
                await bootstrap.persistChats(payload.chats);
              }}
              onSimulatePulse={swarm.handleSimulatePeerPulse}
              isBackingUp={swarm.isBackingUp}
              backupSuccessMessage={swarm.backupSuccessMessage}
              vaultErrorMessage={swarm.vaultErrorMessage}
              storageBackend={bootstrap.storageBackend}
              pendingOutboxCount={bootstrap.pendingOutboxCount}
              onFlushOutboxToServer={() => bootstrap.flushOutboxToServer().then(() => undefined)}
            />
          </ErrorBoundary>
        )}

        {shell.activeTab === 'analytics' && (
          <ErrorBoundary level="section" sectionName="Studio Analytics" theme={theme}>
            <AdminAnalyticsDashboard
              appointments={booking.appointments}
              artists={bootstrap.artists}
              onReleaseEscrow={booking.handleReleaseEscrow}
              onTriggerReminder={booking.handleTriggerAppointmentReminder}
            />
          </ErrorBoundary>
        )}
      </main>

      <AdCampaignManagerModal
        isOpen={adsEngine.isAdManagerOpen}
        onClose={adsEngine.closeAdManager}
        ads={adsEngine.ads}
        onCreateCampaign={adsEngine.handleCreateAdCampaign}
        theme={theme}
        t={t}
      />

      <LightboxModal
        item={portfolio.selectedLightboxItem}
        onClose={portfolio.closeLightbox}
        onBookThisLook={(look) =>
          portfolio.handleStartBookingWithLookFromLightbox(look, booking.handleStartBookingWithLook)
        }
        onLikeToggle={portfolio.handleToggleLike}
        isLiked={
          portfolio.selectedLightboxItem
            ? portfolio.likedIds.has(portfolio.selectedLightboxItem.id)
            : false
        }
        onSaveToggle={portfolio.handleToggleSave}
        isSaved={
          portfolio.selectedLightboxItem
            ? portfolio.savedIds.has(portfolio.selectedLightboxItem.id)
            : false
        }
      />

      <BookingModal
        isOpen={booking.isBookingModalOpen}
        onClose={() => booking.setIsBookingModalOpen(false)}
        artists={bootstrap.artists}
        initialArtist={booking.bookingArtistTarget}
        initialLook={booking.bookingLookTarget}
        onProceedToCheckout={booking.handleProceedToCheckout}
        onTestSMS={(phone, artistName, serviceName, date, time) => {
          reminderService.dispatch24HourReminder({
            id: 'test-preview',
            clientName: DEMO_CLIENT_PROFILE.name,
            clientPhone: phone,
            clientEmail: DEMO_CLIENT_PROFILE.email,
            artistId: '',
            artistName,
            artistAvatar: '',
            serviceId: '',
            serviceName,
            price: 150,
            currency: 'USD',
            date,
            timeSlot: time,
            status: 'confirmed',
            remindersEnabled: true,
            pushReminderScheduled: true,
            smsReminderScheduled: true,
            createdAt: new Date().toISOString(),
          });
        }}
        onTestPush={(artistName, serviceName) => {
          void reminderService.requestPushPermission();
          reminderService.dispatch2HourReminder({
            id: 'test-push',
            clientName: DEMO_CLIENT_PROFILE.name,
            clientPhone: DEMO_CLIENT_PROFILE.phone,
            clientEmail: DEMO_CLIENT_PROFILE.email,
            artistId: '',
            artistName,
            artistAvatar: '',
            serviceId: '',
            serviceName,
            price: 150,
            currency: 'USD',
            date: getRelativeDateISO(1),
            timeSlot: '14:30',
            status: 'confirmed',
            remindersEnabled: true,
            pushReminderScheduled: true,
            smsReminderScheduled: true,
            createdAt: new Date().toISOString(),
          });
        }}
      />

      <CheckoutModal
        isOpen={booking.isCheckoutOpen}
        onClose={() => booking.setIsCheckoutOpen(false)}
        bookingDetails={booking.pendingBookingDetails}
        onPaymentSuccess={booking.handlePaymentSuccess}
        onHostedPendingCreated={booking.handleHostedPendingCreated}
      />

      <ErrorBoundary level="section" sectionName="Studio Chat" theme={theme}>
        <ChatDrawer
          isOpen={chat.isChatOpen}
          onClose={chat.closeChat}
          messages={chat.chatMessages}
          onSendMessage={chat.handleSendMessage}
          artists={bootstrap.artists}
          userRole={shell.userRole}
          identitySession={identity.session}
          wsStatus={swarm.wsStatus}
          activeThreadId={chat.activeThreadId}
          onSelectThread={chat.setActiveThreadId}
          onBookService={(artist, serviceName) => {
            const srv = artist.services.find((s) => s.name === serviceName) || artist.services[0];
            booking.handleProceedToCheckout({
              artist,
              service: srv,
              date: getRelativeDateISO(2),
              timeSlot: '14:30',
              clientName: DEMO_CLIENT_PROFILE.name,
              clientPhone: DEMO_CLIENT_PROFILE.phone,
              clientEmail: DEMO_CLIENT_PROFILE.email,
              customNotes: 'Quoted service booked from studio chat.',
              enablePush: true,
              enableSMS: false,
            });
          }}
        />
      </ErrorBoundary>

      <AndroidPermissionsModal
        isOpen={shell.isPermissionsModalOpen}
        onClose={() => shell.setIsPermissionsModalOpen(false)}
        t={t}
      />

      <ClientAppointmentsModal
        isOpen={booking.isAppointmentsModalOpen}
        onClose={() => booking.setIsAppointmentsModalOpen(false)}
        appointments={booking.appointments}
        artists={bootstrap.artists}
        onOpenBooking={() => booking.setIsBookingModalOpen(true)}
        onResetLocalData={handleResetDemoData}
        storageBackend={bootstrap.storageBackend}
        storageHealth={bootstrap.storageHealth}
        pendingOutboxCount={bootstrap.pendingOutboxCount}
        theme={theme}
        onNotification={(msg) => {
          const calLabel = formatAppMessage('app.calendar_toast_title', {}, currentLanguage);
          shell.pushToast({
            id: createId('toast-cal'),
            type: 'push',
            title: calLabel,
            message: msg,
            timestamp: new Date().toLocaleTimeString(),
            phoneOrTarget: calLabel,
          });
        }}
      />

      <PasskeyAuthModal
        isOpen={identity.isAuthModalOpen}
        onClose={identity.closeAuthModal}
        session={identity.session}
        passkeys={identity.passkeys}
        capabilities={identity.capabilities}
        isBusy={identity.isBusy}
        authError={identity.authError}
        currentRole={shell.userRole}
        theme={theme}
        onRegisterPasskey={identity.handleRegisterPasskey}
        onSignInWithPasskey={identity.handleSignInWithPasskey}
        onCreateDemoFallback={identity.handleCreateDemoFallbackPasskey}
        onSignInDemoFallback={identity.handleSignInDemoPasskey}
        onSignOut={identity.handleSignOut}
        onRevokePasskey={identity.handleRevokePasskey}
      />

      <ToastNotification notifications={shell.toasts} onDismiss={shell.dismissToast} />

      <footer className="border-t border-[var(--border)] bg-[var(--bg)] py-8 pb-24 md:pb-8 text-xs text-[var(--text-muted)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="font-display text-lg font-semibold text-[var(--text)]">Nailix</span>
            <span aria-hidden="true">·</span>
            <span>© {new Date().getFullYear()}</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => booking.setIsAppointmentsModalOpen(true)}
              className="hover:text-[var(--text)] transition-colors cursor-pointer"
            >
              {labels.footerBookings}
            </button>
            <button
              type="button"
              onClick={identity.openAuthModal}
              className="hover:text-[var(--text)] transition-colors cursor-pointer"
            >
              {labels.footerPrivacy}
            </button>
            <button
              type="button"
              onClick={() => shell.setActiveTab('more')}
              className="hover:text-[var(--text)] transition-colors cursor-pointer"
            >
              {labels.footerStudio}
            </button>
            <button
              type="button"
              onClick={() => shell.setIsPermissionsModalOpen(true)}
              className="hover:text-[var(--text)] transition-colors cursor-pointer"
            >
              {labels.footerPermissions}
            </button>
          </div>
        </div>
      </footer>

      <AndroidBottomNav
        activeTab={shell.activeTab}
        setActiveTab={shell.setActiveTab}
        unreadChatCount={chat.unreadChatCount}
        onOpenChat={chat.openChat}
        currentLanguage={currentLanguage}
      />
    </div>
  );
}

export default function App() {
  const chrome = useAppChrome();
  const labels = getEditorialLabels(chrome.currentLanguage);
  const [storageBannerError, setStorageBannerError] = useState<string | null>(null);

  const handleStorageError = useCallback((message: string) => {
    setStorageBannerError(message);
  }, []);

  const bootstrap = useSalonBootstrap({
    onStorageError: handleStorageError,
  });

  if (!bootstrap.isHydrated || !bootstrap.bootstrapData) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-[var(--bg)] text-[var(--text)]">
        <div className="text-center space-y-3">
          <p className="font-display text-3xl font-semibold tracking-tight text-[var(--text)]">
            Nailix
          </p>
          <p className="text-xs text-[var(--text-muted)]">{labels.loadingText}</p>
          {storageBannerError && (
            <p className="text-xs text-[var(--danger)] max-w-xs mx-auto pt-2">
              {storageBannerError}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {storageBannerError && (
        <div
          role="alert"
          className="fixed bottom-20 md:bottom-5 left-4 z-50 max-w-sm rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-3 text-xs text-[var(--text)] shadow-lg flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 text-[var(--danger)] shrink-0 mt-0.5" />
          <div className="flex-1 space-y-0.5">
            <div className="font-medium">{labels.storageWarningTitle}</div>
            <p className="text-[11px] text-[var(--text-secondary)]">{storageBannerError}</p>
          </div>
          <button
            type="button"
            onClick={() => setStorageBannerError(null)}
            className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            aria-label="Close warning"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      <SalonApp
        key={bootstrap.resetEpoch}
        initialData={bootstrap.bootstrapData}
        bootstrap={bootstrap}
        chrome={chrome}
        onReportError={handleStorageError}
      />
    </>
  );
}
