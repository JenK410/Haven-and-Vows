(() => {
  const status = document.getElementById('portal-status');
  const unconfigured = document.getElementById('portal-unconfigured');
  const authPanel = document.getElementById('auth-panel');
  const accountPanel = document.getElementById('account-panel');
  const signInForm = document.getElementById('signin-form');
  const signUpForm = document.getElementById('signup-form');
  const resetForm = document.getElementById('reset-form');
  const recoveryForm = document.getElementById('recovery-form');
  const projectForm = document.getElementById('project-form');
  const projectList = document.getElementById('projects-list');
  let client;
  let authMode = 'signin';
  let currentSession = null;
  let selectedProject = null;
  let purchaseProduct = null;
  let onboardingProject = null;
  let activeWorkspaceProject = null;
  let pricingIsInitial = true;

  const say = (message, isError = false) => {
    status.textContent = message;
    status.classList.toggle('portal-error', isError);
  };
  const hideAuthForms = () => {
    signInForm.hidden = true;
    signUpForm.hidden = true;
    resetForm.hidden = true;
    recoveryForm.hidden = true;
  };
  const showAuthMode = (mode) => {
    authMode = mode;
    hideAuthForms();
    document.getElementById('auth-heading').textContent = mode === 'signup' ? 'Begin your account.' : 'Welcome back.';
    document.getElementById('auth-description').textContent = mode === 'signup'
      ? 'Create a secure account for your private planning space.'
      : 'Sign in to continue to your private planning space.';
    if (mode === 'signup') signUpForm.hidden = false;
    else signInForm.hidden = false;
    document.querySelectorAll('[data-auth-mode]').forEach((button) => {
      button.setAttribute('aria-selected', String(button.dataset.authMode === mode));
    });
  };
  const addText = (parent, tag, value, className) => {
    const element = document.createElement(tag);
    element.textContent = value;
    if (className) element.className = className;
    parent.append(element);
    return element;
  };

  document.querySelectorAll('[data-auth-mode]').forEach((button) => button.addEventListener('click', () => showAuthMode(button.dataset.authMode)));
  document.getElementById('reset-link').addEventListener('click', () => {
    hideAuthForms();
    resetForm.hidden = false;
    document.getElementById('auth-heading').textContent = 'Reset your password.';
    document.getElementById('auth-description').textContent = 'We’ll send a secure reset link to the email on your account.';
  });
  document.querySelectorAll('[data-back-signin]').forEach((button) => button.addEventListener('click', () => showAuthMode('signin')));

  const showWorkspace = async (session, preferredProjectId = null) => {
    authPanel.hidden = true;
    accountPanel.hidden = false;
    status.hidden = true;
    document.getElementById('account-email').textContent = session.user.email || '';
    currentSession = session;
    projectList.replaceChildren();
    projectList.hidden = false;
    document.getElementById('wedding-workspace').hidden = true;
    document.getElementById('onboarding-pricing').hidden = true;
    projectForm.hidden = true;
    say('Loading your wedding projects…');
    status.hidden = false;
    const { data: projects, error } = await client.from('wedding_projects')
      .select('id,display_name,partner_one_name,partner_two_name,wedding_date,access_state,access_expires_at,plan_tier,ceremony_approach,currency_code,estimated_guest_count,estimated_budget,city,region,wedding_type,planning_stage,timezone,pricing_onboarding_completed_at')
      .order('created_at', { ascending: false });
    if (error) {
      say(`Could not load your projects: ${error.message}`, true);
      return;
    }
    const incompleteProject = projects.find((project) => (!preferredProjectId || project.id === preferredProjectId) && !project.pricing_onboarding_completed_at && ['active', 'setup'].includes(project.access_state));
    if (incompleteProject) {
      onboardingProject = incompleteProject;
      activeWorkspaceProject = incompleteProject;
      pricingIsInitial = true;
      projectList.hidden = true;
      projectForm.hidden = true;
      document.getElementById('onboarding-pricing').hidden = false;
      status.hidden = false;
      say('Your wedding details are saved. Review the planning options below, then choose how you would like to begin.');
      document.getElementById('onboarding-start-free').textContent = 'Continue with The Beginning · Free';
      window.renderPortalOnboardingPricing?.(false);
      document.getElementById('onboarding-pricing').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (projects.length === 1 && ['active', 'read_only', 'setup'].includes(projects[0].access_state)) {
      activeWorkspaceProject = projects[0];
      pricingIsInitial = false;
      window.initWeddingWorkspace(client, session, projects[0]);
      return;
    }
    status.hidden = true;
    if (!projects.length) {
      addText(projectList, 'p', 'There are no wedding projects on this account yet.');
      projectForm.hidden = false;
      return;
    }
    projectForm.hidden = true;
    projects.forEach((project) => {
      const card = document.createElement('article');
      card.className = 'portal-project-card';
      const title = project.display_name || [project.partner_one_name, project.partner_two_name].filter(Boolean).join(' & ') || 'Wedding project';
      addText(card, 'h3', title);
      const names = [project.partner_one_name, project.partner_two_name].filter(Boolean).join(' & ');
      if (names && names !== title) addText(card, 'p', names);
      addText(card, 'p', project.wedding_date ? new Date(`${project.wedding_date}T12:00:00`).toLocaleDateString() : 'Date not set');
      const stateText = project.access_state === 'active'
        ? 'Your Complete workspace is active.'
        : project.access_state === 'read_only'
          ? 'This project is available as a read-only archive.'
          : project.access_state === 'suspended'
            ? 'This project is currently unavailable. Contact support for help.'
            : 'Free Starter workspace · basic checklist, budget, and guest list.';
      addText(card, 'p', stateText, 'note');
      if (project.access_state === 'active' || project.access_state === 'read_only' || project.access_state === 'setup') {
        const openButton = addText(card, 'button', project.access_state === 'setup' ? 'Open Starter workspace' : 'Open planning workspace', 'button');
        openButton.type = 'button';
        openButton.addEventListener('click', () => {
          activeWorkspaceProject = project;
          pricingIsInitial = false;
          window.initWeddingWorkspace(client, currentSession, project);
        });
      }
      projectList.append(card);
    });
  };

  const purchasePanel = document.getElementById('portal-purchase');
  const purchaseButton = document.getElementById('purchase-button');
  const termsCheck = document.getElementById('purchase-terms-check');
  const showPurchase = () => {
    if (!purchaseProduct || !selectedProject) return;
    document.getElementById('purchase-name').textContent = purchaseProduct.name;
    document.getElementById('purchase-description').textContent = purchaseProduct.description;
    document.getElementById('purchase-price').textContent = new Intl.NumberFormat(undefined, { style: 'currency', currency: purchaseProduct.currency_code }).format(Number(purchaseProduct.effective_price_amount));
    const terms = document.getElementById('purchase-terms-link');
    terms.href = purchaseProduct.terms_url;
    purchasePanel.hidden = false;
    termsCheck.checked = false;
    purchaseButton.disabled = true;
    purchasePanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  window.beginPortalPurchase = async (project) => {
    selectedProject = project;
    await loadPurchaseProduct();
    if (purchaseProduct) showPurchase();
    else say('The Complete license is not available for purchase yet. Your Starter workspace remains available.');
  };
  document.getElementById('onboarding-start-free').addEventListener('click', async () => {
    if (!onboardingProject || !currentSession) return;
    if (!pricingIsInitial) {
      const project = onboardingProject;
      onboardingProject = null;
      document.getElementById('onboarding-pricing').hidden = true;
      status.hidden = true;
      document.getElementById('onboarding-start-free').disabled = false;
      document.getElementById('onboarding-start-free').textContent = 'Continue with The Beginning · Free';
      activeWorkspaceProject = project;
      window.initWeddingWorkspace(client, currentSession, project);
      return;
    }
    const button = document.getElementById('onboarding-start-free');
    button.disabled = true;
    say('Opening your free planning space…');
    const { error } = await client.from('wedding_projects')
      .update({ pricing_onboarding_completed_at: new Date().toISOString() })
      .eq('id', onboardingProject.id);
    if (error) {
      say('Your choice could not be saved. Please try again. ' + error.message, true);
      button.disabled = false;
      return;
    }
    onboardingProject = null;
    await showWorkspace(currentSession);
  });
  document.getElementById('workspace-packages').addEventListener('click', () => {
    if (!activeWorkspaceProject) return;
    onboardingProject = activeWorkspaceProject;
    pricingIsInitial = false;
    document.getElementById('wedding-workspace').hidden = true;
    document.getElementById('onboarding-pricing').hidden = false;
    document.getElementById('onboarding-start-free').disabled = false;
    document.getElementById('onboarding-start-free').textContent = 'Back to your planning space';
    status.hidden = false;
    say('Review packages, service pricing, and add-ons. Add-on requests are quoted in writing; nothing is purchased from this page.');
    window.renderPortalOnboardingPricing?.(true);
    document.getElementById('onboarding-pricing').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  document.getElementById('onboarding-pricing').addEventListener('pricing-onboarding:purchase', () => {
    if (onboardingProject) void window.beginPortalPurchase(onboardingProject);
  });
  termsCheck.addEventListener('change', () => { purchaseButton.disabled = !termsCheck.checked; });
  purchaseButton.addEventListener('click', async () => {
    if (!termsCheck.checked || !currentSession || !selectedProject) return;
    purchaseButton.disabled = true;
    purchaseButton.textContent = 'Opening secure checkout…';
    say('Preparing your secure Stripe checkout…');
    try {
      const result = await fetch('/api/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentSession.access_token}` },
        body: JSON.stringify({ weddingId: selectedProject.id, requestId: crypto.randomUUID(), termsAccepted: true, quotedPrice: Number(purchaseProduct.effective_price_amount) })
      });
      const data = await result.json();
      if (!result.ok || !data.url) throw new Error(data.error || 'Checkout could not be started.');
      location.assign(data.url);
    } catch (error) {
      say(error.message || 'Checkout could not be started.', true);
      purchaseButton.textContent = 'Continue to secure checkout';
      purchaseButton.disabled = !termsCheck.checked;
    }
  });
  const loadPurchaseProduct = async () => {
    const { data, error } = await client.from('portal_products')
      .select('name,description,price_amount,regular_price_amount,promotional_price_amount,promotion_enabled,promotion_starts_at,promotion_ends_at,currency_code,terms_url,terms_version')
      .eq('product_key', 'complete-wedding-planning-portal').eq('is_published', true).maybeSingle();
    if (!error && data?.terms_url && data?.terms_version) {
      const now=Date.now();
      const promotionActive=data.promotion_enabled&&(!data.promotion_starts_at||new Date(data.promotion_starts_at).getTime()<=now)&&(!data.promotion_ends_at||new Date(data.promotion_ends_at).getTime()>=now);
      purchaseProduct={...data,effective_price_amount:promotionActive?data.promotional_price_amount:data.regular_price_amount};
    }
  };
  const checkoutState = new URLSearchParams(location.search).get('checkout');
  if (checkoutState === 'success') say('Payment received. Your license will activate after secure payment confirmation. Refresh this page in a few moments.');
  if (checkoutState === 'cancelled') say('Checkout was cancelled. Your wedding details are saved; you can return to checkout when ready.');

  const config = window.HAVEN_PORTAL_CONFIG || {};
  if (!window.supabase?.createClient || !config.supabaseUrl || !config.publishableKey) {
    say('The client portal has its own sign-in and account-creation area. Account access is awaiting secure service configuration.');
    unconfigured.hidden = false;
    authPanel.hidden = false;
    showAuthMode('signin');
    authPanel.querySelectorAll('form input, form button[type="submit"]').forEach((control) => { control.disabled = true; });
    return;
  }

  try {
    client = window.supabase.createClient(config.supabaseUrl, config.publishableKey, {
      auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
    });
  } catch {
    say('The portal configuration is invalid. Please try again later.', true);
    unconfigured.hidden = false;
    return;
  }
  status.textContent = 'Secure account service connected.';
  void loadPurchaseProduct();
  authPanel.hidden = false;
  showAuthMode(new URLSearchParams(location.search).get('flow') === 'recovery' ? 'signin' : 'signin');

  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      accountPanel.hidden = true;
      authPanel.hidden = false;
      hideAuthForms();
      recoveryForm.hidden = false;
      document.getElementById('auth-heading').textContent = 'Choose a new password.';
      document.getElementById('auth-description').textContent = 'Use at least 12 characters.';
    } else if (session) {
      void showWorkspace(session);
    } else {
      accountPanel.hidden = true;
      authPanel.hidden = false;
      status.hidden = false;
      say('Secure account service connected.');
      showAuthMode('signin');
    }
  });

  signInForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!signInForm.reportValidity()) return;
    const fields = new FormData(signInForm);
    say('Signing in…');
    const { error } = await client.auth.signInWithPassword({ email: fields.get('email'), password: fields.get('password') });
    if (error) say(error.message, true);
  });

  signUpForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!signUpForm.reportValidity()) return;
    const fields = new FormData(signUpForm);
    say('Creating your account…');
    const { data, error } = await client.auth.signUp({
      email: fields.get('email'), password: fields.get('password'),
      options: { data: { display_name: fields.get('name') }, emailRedirectTo: `${location.origin}/client-portal` }
    });
    if (error) say(error.message, true);
    else if (!data.session) say('Check your email for a verification link, then return here to sign in.');
  });

  resetForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!resetForm.reportValidity()) return;
    say('Sending a password reset link…');
    const email = new FormData(resetForm).get('email');
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/client-portal?flow=recovery` });
    say(error ? error.message : 'If that account exists, a password reset link has been sent.');
  });

  recoveryForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!recoveryForm.reportValidity()) return;
    say('Updating your password…');
    const password = new FormData(recoveryForm).get('password');
    const { error } = await client.auth.updateUser({ password });
    say(error ? error.message : 'Password updated. You can now use your account.');
    if (!error) showAuthMode('signin');
  });

  projectForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!projectForm.reportValidity()) return;
    const fields = new FormData(projectForm);
    say('Saving your wedding details…');
    const { data: weddingId, error } = await client.rpc('create_wedding_project', {
      partner_one: fields.get('partner_one'),
      partner_two: fields.get('partner_two'),
      event_date: fields.get('wedding_date') || null,
      display_title: fields.get('display_name') || null,
      project_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      ceremony_style: fields.get('ceremony_approach') || 'undecided'
    });
    if (error) say(error.message, true);
    else {
      const extra = await client.from('wedding_projects').update({
        wedding_type: fields.get('wedding_type') || 'wedding',
        city: fields.get('city') || null,
        region: fields.get('region') || null,
        estimated_guest_count: fields.get('estimated_guest_count') ? Number(fields.get('estimated_guest_count')) : null,
        estimated_budget: fields.get('estimated_budget') ? Number(fields.get('estimated_budget')) : null,
        currency_code: fields.get('currency_code') || 'USD',
        planning_stage: fields.get('planning_stage') || 'just_started',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      }).eq('id', weddingId);
      if (extra.error) { say(`Wedding created, but some details could not be saved: ${extra.error.message}`, true); return; }
      projectForm.reset();
      say('Your Starter workspace is ready.');
      const { data } = await client.auth.getSession();
      if (data.session) await showWorkspace(data.session, weddingId);
    }
  });

  document.getElementById('signout-button').addEventListener('click', async () => {
    say('Signing out…');
    const { error } = await client.auth.signOut();
    if (error) say(error.message, true);
  });
  document.getElementById('workspace-back').addEventListener('click', () => {
    document.getElementById('wedding-workspace').hidden = true;
    projectList.hidden = false;
    document.getElementById('onboarding-pricing').hidden = true;
    document.getElementById('portal-purchase').hidden = true;
    selectedProject = null;
    activeWorkspaceProject = null;
  });
})();
