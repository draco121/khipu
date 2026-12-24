import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Button } from '../../src/components/ui/Button.jsx';
import { DropdownSelect } from '../../src/components/ui/DropdownSelect.jsx';
import { Input, PasswordInput, Select, Textarea, Field } from '../../src/components/ui/Input.jsx';
import { Badge } from '../../src/components/ui/Badge.jsx';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '../../src/components/ui/Card.jsx';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../src/components/ui/Tabs.jsx';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '../../src/components/ui/Accordion.jsx';
import { Sheet, SheetTrigger, SheetContent, SheetClose } from '../../src/components/ui/Sheet.jsx';
import { FloatingComposer } from '../../src/components/gemini/FloatingComposer.jsx';
import { TonalSurface } from '../../src/components/gemini/TonalSurface.jsx';
import { ProgressiveDisclosureRow } from '../../src/components/gemini/ProgressiveDisclosureRow.jsx';
import { ThemeToggle } from '../../src/components/gemini/ThemeToggle.jsx';
import { PublicNavbar } from '../../src/components/gemini/PublicNavbar.jsx';
import { SmoothScrollProvider } from '../../src/components/scrolly/SmoothScrollProvider.jsx';
import { ScrollyStage } from '../../src/components/scrolly/ScrollyStage.jsx';
import { ShaderCanvas } from '../../src/components/shaders/ShaderCanvas.jsx';
import { ShaderBanner } from '../../src/components/shaders/ShaderBanner.jsx';
import { ASCII_GLYPHS, ASCII_GLYPH_COUNT, VERTEX_SHADER, SHADER_SCENES } from '../../src/components/shaders/vigillShaders.js';
import { VigillLogo } from '../../src/components/VigillLogo.jsx';
import { SUPPORTED_TOOL_IDS, normalizeToolId, getToolMeta, ToolIcon, ToolChip, ToolLogoStrip } from '../../src/components/ToolIcons.jsx';

describe('UI primitives, Gemini chrome, Shaders & Branding', () => {
  it('renders Button, Input, PasswordInput, Select, Textarea, Field, Badge, and Card variants', () => {
    const onClick = vi.fn();
    render(
      <Card variant="elevated">
        <CardHeader>
          <CardTitle>Title</CardTitle>
          <CardDescription>Desc</CardDescription>
        </CardHeader>
        <CardContent>
          <Badge variant="default">New</Badge>
          <Badge variant="success">Live</Badge>
          <Badge variant="warning">Warn</Badge>
          <Badge variant="danger">Err</Badge>
          <Field label="Email" hint="Work email">
            <Input placeholder="you@acme.dev" />
          </Field>
          <PasswordInput placeholder="secret" aria-label="Password" />
          <Select defaultValue="a">
            <option value="a">A</option>
          </Select>
          <Textarea placeholder="notes" />
          <Button onClick={onClick}>Save</Button>
          <Button variant="secondary">Cancel</Button>
          <Button variant="ghost" size="sm">Ghost</Button>
        </CardContent>
        <CardFooter>Footer</CardFooter>
      </Card>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalledTimes(1);

    // Toggle password visibility
    const pwInput = screen.getByLabelText('Password');
    expect(pwInput.getAttribute('type')).toBe('password');
    const toggleBtn = screen.getByRole('button', { name: /show password/i });
    fireEvent.click(toggleBtn);
    expect(pwInput.getAttribute('type')).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: /hide password/i }));
    expect(pwInput.getAttribute('type')).toBe('password');
  });

  it('handles Tabs, Accordion, and Sheet interactions', () => {
    render(
      <div>
        <Tabs defaultValue="t1">
          <TabsList>
            <TabsTrigger value="t1">Tab 1</TabsTrigger>
            <TabsTrigger value="t2">Tab 2</TabsTrigger>
          </TabsList>
          <TabsContent value="t1">Panel 1</TabsContent>
          <TabsContent value="t2">Panel 2</TabsContent>
        </Tabs>

        <Accordion type="single" collapsible>
          <AccordionItem value="q1">
            <AccordionTrigger>Question 1</AccordionTrigger>
            <AccordionContent>Answer 1</AccordionContent>
          </AccordionItem>
        </Accordion>

        <Sheet>
          <SheetTrigger asChild>
            <Button>Open Sheet</Button>
          </SheetTrigger>
          <SheetContent title="Drawer" description="Details">
            <span>Sheet Body</span>
            <SheetClose asChild>
              <Button>Close</Button>
            </SheetClose>
          </SheetContent>
        </Sheet>
      </div>
    );

    expect(screen.getByText('Panel 1')).toBeTruthy();
    const tab2 = screen.getByRole('tab', { name: 'Tab 2' });
    fireEvent.mouseDown(tab2);
    fireEvent.click(tab2);
    fireEvent.keyDown(tab2, { key: 'Enter' });
    expect(screen.getByRole('tab', { name: 'Tab 2' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Question 1' }));
    expect(screen.getByText('Answer 1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Open Sheet' }));
    expect(screen.getByText('Sheet Body')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  });

  it('renders Gemini components, ThemeToggle, PublicNavbar, and Scrolly wrappers', () => {
    const onNavigate = vi.fn();
    const onOpenAuth = vi.fn();
    const onSubmit = vi.fn();

    render(
      <SmoothScrollProvider>
        <PublicNavbar
          activeRoute="home"
          onNavigate={onNavigate}
          onOpenAuth={onOpenAuth}
          isAuthed={false}
        />
        <TonalSurface tone="paper">
          <ProgressiveDisclosureRow
            title="Decision"
            summary="Use WAL"
            badge="T1"
            details="Concurrent reads"
          />
          <FloatingComposer
            value=""
            onChange={() => {}}
            onSubmit={onSubmit}
            placeholder="Ask..."
          />
          <ThemeToggle />
          <ScrollyStage id="stage-1">
            <div>Stage Child</div>
          </ScrollyStage>
        </TonalSurface>
      </SmoothScrollProvider>
    );

    fireEvent.click(screen.getAllByRole('button', { name: /switch to dark/i })[0]);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    fireEvent.click(screen.getAllByRole('button', { name: /switch to light/i })[0]);
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    // Primary nav contains Support instead of Docs; Docs sits outside with an external-link icon
    const primaryNav = screen.getByRole('navigation', { name: 'Primary' });
    const primaryLabels = Array.from(primaryNav.querySelectorAll('a')).map((a) => a.textContent.trim());
    expect(primaryLabels).toEqual(['Features', 'Benchmarks', 'Pricing', 'Support', 'About']);
    expect(primaryNav.querySelector('a[href="/docs"]')).toBeNull();

    const supportLink = primaryNav.querySelector('a[href="/support"]');
    fireEvent.click(supportLink);
    expect(onNavigate).toHaveBeenCalledWith('support', expect.anything());

    const docsLink = document.querySelector('header a[href="/docs"]');
    expect(docsLink).toBeTruthy();
    expect(primaryNav.contains(docsLink)).toBe(false);
    expect(docsLink.querySelector('svg')).toBeTruthy();
    fireEvent.click(docsLink);
    expect(onNavigate).toHaveBeenCalledWith('docs', expect.anything(), 'quickstart');

    // Mobile drawer renders Support once in main nav and Docs in a separated section
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(mobileNav.querySelectorAll('a[href="/support"]').length).toBe(1);
    const mobileDocs = mobileNav.querySelector('a[href="/docs"]');
    expect(mobileDocs).toBeTruthy();
    expect(mobileDocs.querySelector('svg')).toBeTruthy();
    expect(mobileDocs.parentElement.className).toContain('border-t');
  });

  it('shows only Open app (no duplicate Console button) in PublicNavbar when signed in', () => {
    const onNavigate = vi.fn();
    const onOpenConsole = vi.fn();
    render(
      <PublicNavbar
        route="landing"
        user={{ uid: 'u1', email: 'dev@acme.dev' }}
        onNavigate={onNavigate}
        onOpenConsole={onOpenConsole}
      />
    );
    expect(screen.getByRole('button', { name: 'Open app' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Console' })).toBeNull();
  });

  it('supports DropdownSelect open, arrow-key navigation, selection, and Escape close', () => {
    const onChange = vi.fn();
    render(
      <DropdownSelect
        ariaLabel="Filter by kind"
        value="all"
        onChange={onChange}
        options={[
          { value: 'all', label: 'All kinds' },
          { value: 'decision', label: 'Decision' },
          { value: 'dead_end', label: 'Dead end' },
        ]}
      />
    );
    const trigger = screen.getByRole('combobox', { name: 'Filter by kind' });
    expect(trigger.textContent).toContain('All kinds');
    fireEvent.click(trigger);
    expect(screen.getByRole('listbox', { name: 'Filter by kind' })).toBeTruthy();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('decision');
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('renders Shaders (fallback when WebGL absent), VigillLogo, and ToolIcons', () => {
    expect(ASCII_GLYPHS.length).toBeGreaterThan(0);
    expect(ASCII_GLYPH_COUNT).toBe(16);
    expect(VERTEX_SHADER).toContain('gl_Position');
    expect(SHADER_SCENES['dot-matrix']).toBeTruthy();
    expect(SHADER_SCENES.ascii).toBeTruthy();
    expect(SHADER_SCENES['landing-continuous']).toBeTruthy();

    expect(SUPPORTED_TOOL_IDS.length).toBeGreaterThan(0);
    expect(normalizeToolId('Claude Code')).toBe('claude-code');
    expect(getToolMeta('cursor').label).toBeTruthy();

    const { container } = render(
      <div>
        <VigillLogo size={28} />
        <VigillLogo size={24} decorative={false} />
        <ShaderCanvas scene="dot-matrix" />
        <ShaderBanner scene="ascii" title="Banner" />
        {SUPPORTED_TOOL_IDS.map((id) => (
          <ToolIcon key={id} tool={id} />
        ))}
        <ToolChip tool="claude-code" />
        <ToolLogoStrip />
      </div>
    );
    expect(container.querySelector('svg')).toBeTruthy();
  });
});
