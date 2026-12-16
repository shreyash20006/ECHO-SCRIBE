import { useState } from 'react';
import {
  AppShell,
  BottomSheet,
  BottomNavigation,
  ConfirmationDialog,
  FormField,
  IconButton,
  MetricCard,
  MobileHeader,
  OrderTimeline,
  PrimaryButton,
  SearchBar,
  SecondaryButton,
  SelectField,
  StatusBadge,
  StepIndicator,
  SurfaceCard,
  ToastNotification,
} from './AppStitchUIComponents';
import { LayoutDashboard, Package, ShoppingBag, User } from 'lucide-react';

export function ComponentShowcase() {
  const [search, setSearch] = useState('');
  const [selectVal, setSelectVal] = useState('1');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toastOpen, setToastOpen] = useState(false);

  return (
    <AppShell
      header={
        <MobileHeader
          title="UI Showcase"
          subtitle="Phase 2.1 Component Foundation"
          showBack
          onBack={() => window.history.back()}
          badge="QA"
        />
      }
      navigation={
        <BottomNavigation
          items={[
            { id: 'home', label: 'Home', icon: LayoutDashboard, active: true },
            { id: 'orders', label: 'Orders', icon: Package, badge: 3 },
            { id: 'cart', label: 'Cart', icon: ShoppingBag },
            { id: 'profile', label: 'Profile', icon: User },
          ]}
          onSelect={id => console.log('Selected nav tab:', id)}
        />
      }
    >
      <div className="p-4 flex flex-col gap-6 max-w-xl mx-auto pb-28">
        <section className="flex flex-col gap-3">
          <h2 className="font-headline text-headline-md text-[var(--text)]">Buttons & Icon Triggers</h2>
          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton>Primary CTA</PrimaryButton>
            <SecondaryButton>Secondary Action</SecondaryButton>
            <IconButton icon={Package} ariaLabel="Notifications" badge={5} />
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-headline text-headline-md text-[var(--text)]">Cards & Badges</h2>
          <SurfaceCard variant="interactive" onClick={() => setToastOpen(true)}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-title text-title-md text-[var(--text)]">Sample Interactive Surface Card</h3>
                <p className="font-body text-body-md text-[var(--muted)]">Tap to test Toast Notification</p>
              </div>
              <StatusBadge status="Completed" variant="success" />
            </div>
          </SurfaceCard>

          <MetricCard title="Active Orders" value="14" change={12.4} isPositive subtitle="vs last month" />
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-headline text-headline-md text-[var(--text)]">Form Inputs & Search</h2>
          <SearchBar value={search} onChange={setSearch} placeholder="Search components..." onClear={() => setSearch('')} />
          <FormField label="Full Name" hint="Enter student full name">
            <input
              type="text"
              placeholder="e.g. Rahul Sharma"
              className="w-full min-h-[48px] rounded-md bg-[var(--surface)] border border-[var(--border)] px-3.5 text-[var(--text)]"
            />
          </FormField>
          <SelectField
            label="Course"
            value={selectVal}
            onChange={setSelectVal}
            options={[
              { value: '1', label: 'B.Tech Computer Science' },
              { value: '2', label: 'B.Pharm' },
            ]}
          />
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-headline text-headline-md text-[var(--text)]">Step Indicator & Timeline</h2>
          <StepIndicator steps={['Course', 'Manual', 'Handover', 'Submit']} currentStep={1} />
          <OrderTimeline
            stages={[
              { id: '1', title: 'Order Submitted', description: 'Student requested manual', status: 'completed' },
              { id: '2', title: 'Writer Assigned', description: 'Writer preparation active', status: 'active' },
              { id: '3', title: 'Campus Delivery', description: 'Runner pickup pending', status: 'pending' },
            ]}
          />
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-headline text-headline-md text-[var(--text)]">Dialogs & Sheets</h2>
          <div className="flex gap-3">
            <SecondaryButton onClick={() => setDialogOpen(true)}>Open Dialog</SecondaryButton>
            <SecondaryButton onClick={() => setSheetOpen(true)}>Open Bottom Sheet</SecondaryButton>
          </div>
        </section>

        <ConfirmationDialog
          isOpen={dialogOpen}
          title="Confirm Action"
          message="Are you sure you want to test this confirmation dialog?"
          onConfirm={() => {
            setDialogOpen(false);
            setToastOpen(true);
          }}
          onCancel={() => setDialogOpen(false)}
        />

        <BottomSheet isOpen={sheetOpen} onClose={() => setSheetOpen(false)} title="Sample Bottom Sheet">
          <div className="p-2 flex flex-col gap-3">
            <p className="font-body text-body-md text-[var(--muted)]">This is an accessible mobile bottom drawer sheet with smooth backdrop exit.</p>
            <PrimaryButton fullWidth onClick={() => setSheetOpen(false)}>Done</PrimaryButton>
          </div>
        </BottomSheet>

        <ToastNotification
          isOpen={toastOpen}
          message="Action confirmed successfully!"
          type="success"
          onDismiss={() => setToastOpen(false)}
        />
      </div>
    </AppShell>
  );
}
