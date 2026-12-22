// SPDX-License-Identifier: GPL-3.0-or-later
import {
  FCS_SINGLE_TAB,
  FCS1_BASE,
  GBOX_TAB,
  MODII_TAB,
  gboxNotchHeight,
  US_BOX_HEAD,
  FUTURES_TAB_HOLES,
  FIN_BASE_LABEL,
  FIN_MAX_CANT,
  FIN_MAX_TOE,
  FIN_MAX_FRONT_OVERHANG,
  FIN_EXPORT_MIN_THICKNESS,
  FIN_MIN_THICKNESS,
  FIN_MIN_THICKNESS_LIMITS,
  FUTURES_TABS,
  rearClearance,
} from '@openshaper/kernel';
import { Link } from 'react-router-dom';
import { shortcutKeys } from '../../shortcuts';
import { DocsPage, HelpFigure, Section, Term, Terms } from './DocsPage';

/** Kernel cm to a "12.7 mm" string. Numbers come from the kernel so the page can't drift. */
const mm = (cm: number) => `${Number((cm * 10).toFixed(2))} mm`;
const deg = (d: number) => `${Number(d.toFixed(1))}°`;

/**
 * Where testers send feedback, if this deployment says (`VITE_FEEDBACK_EMAIL`): a
 * callout at the top of the help page.
 */
function FeedbackNotice() {
  const email = import.meta.env.VITE_FEEDBACK_EMAIL as string | undefined;
  if (!email) return null;
  return (
    <aside
      aria-label="Feedback"
      className="mb-10 rounded-lg border border-primary/40 bg-primary/10 px-5 py-4 text-foreground"
    >
      Got feedback or found a bug? Email:{' '}
      <a className="font-medium text-primary underline underline-offset-4" href={`mailto:${email}`}>
        {email}
      </a>
    </aside>
  );
}

export default function DocsFinDesigner() {
  const side = FUTURES_TABS.side;
  const centre = FUTURES_TABS.centre;
  const canard = FUTURES_TABS.canard;
  return (
    <DocsPage
      siblings={false}
      notice={<FeedbackNotice />}
      route="/docs/fin-designer"
      title="OpenFinShaper help"
      lede="Everything you need to design a surf fin from scratch — outline, foil, thickness, flex and tab — and export it for CNC machining or 3D printing."
      toc={[
        { id: 'start', label: 'Getting started' },
        { id: 'outline', label: 'Shaping the profile' },
        { id: 'sweep', label: 'How the foil sweeps' },
        { id: 'foil', label: 'Editing the foil' },
        { id: 'slices', label: 'Control sections' },
        { id: 'cant-lines', label: 'Cant lines' },
        { id: 'taper', label: 'Thickness taper' },
        { id: 'flex', label: 'Flex & stiffness' },
        { id: 'base', label: 'Fin tabs & bases' },
        { id: 'tab', label: 'Position, cant & toe' },
        { id: 'analysis', label: '3D & section analysis' },
        { id: 'colours', label: 'Colour key' },
        { id: 'rules', label: 'Built-in guardrails' },
        { id: 'files', label: 'Saving & pairs' },
        { id: 'panel', label: 'CNC panel fit & nesting' },
        { id: 'import', label: 'Importing drawings & ghosts' },
        { id: 'settings', label: 'File settings' },
        { id: 'export', label: 'Exporting for CNC & 3D print' },
      ]}
    >
      <Section id="start" title="Getting started">
        <p>
          Open the <Link to="/fin">fin designer</Link> and pick a template from{' '}
          <strong>New fin</strong>. Think of these templates as quick starting shapes rather than
          fixed models — you can push, pull and reshape every curve as far as you like. Each fin
          sits on a real-world tab that you swap from a dropdown (see{' '}
          <a href="#base">Fin tabs &amp; bases</a>).
        </p>
        <HelpFigure
          src="/images/help/workspace-overview.png"
          alt="OpenFinShaper workspace showing the Profile view on the left and the Foil, Thickness and 3D views on the right"
          caption="The four views stay in sync as you edit. Click the expand icon on any right-hand panel to swap it into the big workspace on the left."
        />
        <p>
          Your fin is always shown four ways at once: <strong>Profile</strong>,{' '}
          <strong>Foil</strong>, <strong>Thickness</strong> and <strong>3D</strong>. One fills the
          big pane on the left while the other three stack on the right. Hit the little expand icon
          on any small pane to swap it into the main workspace and reveal its full toolbar. Live
          measurements (area, depth, base length, rake and overhang) run along the bottom bar.
        </p>
        <Terms>
          <Term name="Side, left or right">
            Starts on the {mm(side.height)} deep Futures side tab with cant built in. Left and right
            fins are named the standard fin-maker way — looking at the bottom of the board with the
            nose pointing up (so a &ldquo;left&rdquo; fin sits on the surfer&apos;s right rail).
          </Term>
          <Term name="Quad rear, left or right">
            Uses the shallower {mm(centre.height)} tab (made for thinner board tails) with cant.
          </Term>
          <Term name="Centre">
            Sits upright on the {mm(centre.height)} tab with a symmetric 50/50 foil.
          </Term>
          <Term name="Twin fin, left or right">
            A tall, raked twin on a side tab with a raised rear overhang behind the box.
          </Term>
          <Term name="Keel, left or right">
            A long, low keel fin with a generous raised underside extending past the back of the
            tab.
          </Term>
          <Term name="Canard, left or right">
            A compact trailer/stabiliser fin centred on an FCS single tab, with a flat inside face
            and zero cant (the board plug sets the cant).
          </Term>
          <Term name="Single fin (US box)">
            A classic 8&quot; ({mm(20.32)}) longboard fin on a US box head with a symmetric {mm(1)}{' '}
            base foil and no cant.
          </Term>
        </Terms>
        <p>
          Lengths show in millimetres by default, or you can switch to inches anytime in{' '}
          <a href="#settings">File settings</a>.
        </p>
      </Section>

      <Section id="outline" title="Shaping the profile">
        <p>
          The Profile view shows your fin side-on over its tab, with the leading edge on the left
          and the trailing edge on the right. Drag any dot or curve handle to tweak the outline.
          Double-click anywhere on the line to add a new point, or select a point and hit{' '}
          <strong>Delete</strong> to remove it.
        </p>
        <p>
          In the toolbar, <strong>+</strong> splits the curve halfway to the next point,{' '}
          <strong>−</strong> deletes the selected point, <strong>Smooth</strong> locks its handles
          into a flowing tangent, and <strong>Corner</strong> lets each side bend independently.
          Drag empty canvas to pan, and scroll to zoom.
        </p>
        <p>
          <strong>Moving a group of points:</strong> hold <strong>Shift</strong> and click multiple
          points to select them together (Shift-click again to drop one). Dragging any selected
          point moves the whole group together and stops automatically if you hit a design limit.
          This works across every curve in the app — profile, foil faces and thickness.
        </p>
        <Terms>
          <Term name="Depth">
            Stretches or shrinks the fin&apos;s height while keeping the base length the same.
          </Term>
          <Term name="Scale tool">
            Click the scale icon at the top left of the Profile view (just below the ghost icon) to
            resize the whole outline proportionally. Drag the corner handle outward to grow the fin
            or inward to shrink it — the back of the base stays anchored to the tab and your
            thickness curve stays untouched. Release to finish (it counts as a single Undo step), or
            press Escape to cancel.
          </Term>
        </Terms>
      </Section>

      <Section id="sweep" title="How the foil sweeps">
        <p>
          OpenFinShaper builds the 3D blade the same way a craftsman hand-foils a fin: the foil
          starts along the base and sweeps smoothly up the blade until it reaches the tip.
        </p>
        <p>
          You&apos;ll see two green lines in the Profile view — <strong>Base foil</strong> at the
          bottom and <strong>Tip foil</strong> near the top. Click either green line (or use the{' '}
          <strong>Base</strong> / <strong>Tip</strong> buttons in the Foil pane) to edit that
          section. Until you change the tip foil, it simply matches the base foil.
        </p>
        <p>
          Drag the green dots at either end of the <strong>Tip foil</strong> line to choose where
          the main sweep finishes and rounds off into the tip. Beyond that line, the tip foil tapers
          cleanly down to the tip point so the top closes smoothly without pinching or creasing.
        </p>
        <p>
          The dashed orange line is the <strong>thickness path</strong> — it marks the thickest
          ridge running up the blade from base to tip. Move the orange end dots in the Profile view
          (or drag the orange <strong>thickest</strong> dot in the Foil view) and both views stay
          locked in sync. The middle orange dot lets you curve that thick ridge along a swept or
          hooked template.
        </p>
        <p>
          <strong>Foiling a raised rear overhang:</strong> by default, fins with a raised rear
          overhang behind the tab (like twins and keels) keep base-foil thickness along the raised
          underside. Click <strong>Foil overhang</strong> in the Profile toolbar to instead taper
          the back half of the foil cleanly down to trailing-edge thickness along the overhang while
          keeping your thickest point in the exact same place.
        </p>
      </Section>

      <Section id="foil" title="Editing the foil">
        <p>
          The Foil view shows your cross-section at true scale — the outside face (cyan) sits above
          the chord line and the inside face (violet) sits below. Use the mouse wheel to zoom in on
          thin sections, and switch between <strong>Base</strong>, <strong>Tip</strong> and any{' '}
          <a href="#slices">control sections</a> using the top buttons.
        </p>
        <HelpFigure
          src="/images/help/foil-view.png"
          alt="Foil view in the large pane with Analysis enabled, showing the outside cyan curve, flat purple inside face, NACA preset dropdown and stacked section comparison"
          caption="Foil view in the main pane with Outside/Inside split, NACA presets and Analysis turned on to compare sections up the blade."
        />
        <p>
          If you&apos;ve set a CNC panel thickness in <a href="#settings">File settings</a>, two
          horizontal reference lines show the faces of your material at true scale — slate grey when
          the foil fits inside the sheet, orange when it pokes out.
        </p>
        <Terms>
          <Term name="Asymmetric (side fins)">
            Gives the inside face its own curve — flat by default (100 / 0). Type any split into the{' '}
            <strong>Outside / Inside</strong> boxes (like 70 / 30 or 80 / 20) and press Enter to
            generate a clean foil with that thickness balance. On an asymmetric foil you can also
            drag the leading or trailing edge slightly off the chord line to add subtle twist or
            camber.
          </Term>
          <Term name="Symmetric">
            Mirrors the curve on both faces (50 / 50) — always locked on for centre fins.
          </Term>
          <Term name="NACA presets">
            Pick a classic 4-digit NACA foil (like 0008, 0010 or 2412) or choose{' '}
            <strong>Other…</strong> to type any custom code, then click <strong>Apply</strong>. You
            can still tweak every point afterwards.
          </Term>
          <Term name="Foil Analysis">
            Click <strong>Analysis</strong> at the top left of the Foil view to overlay faint ghost
            slices from the rest of the fin behind the foil you&apos;re editing. Line them up by{' '}
            <strong>Thickest point</strong>, <strong>Front</strong>, <strong>Rear</strong>, or{' '}
            <strong>On the tab</strong> (showing real cant lean and toe). Hover any slice to see its
            height.
          </Term>
        </Terms>
      </Section>

      <Section id="slices" title="Control sections">
        <p>
          Want the middle of your fin to have a fuller foil, double-foil inside, or a sharper
          leading edge than the base? Click <strong>Add control section</strong> in the Profile
          toolbar to drop a dashed pink line across the blade.
        </p>
        <p>
          Drag the line up or down to place it, then open its tab in the Foil view and shape it
          however you want (NACA presets work here too). OpenFinShaper blends the foil smoothly into
          and out of that section without changing your thickness curve. To remove one, select its
          line or foil tab and click <strong>Remove control section</strong>.
        </p>
        <p>
          Control sections only change foil shape — to bend cant or twist toe higher up the blade,
          use a <a href="#cant-lines">cant line</a>.
        </p>
      </Section>

      <Section id="cant-lines" title="Cant lines">
        <p>
          A <strong>cant line</strong> lets you change cant or toe partway up the fin — handy for
          flared tips, curved wings, or twisted hatchet fins. Click <strong>Add cant line</strong>{' '}
          in the Profile toolbar and drag the pale grey horizontal line to the height where the bend
          should begin.
        </p>
        <p>
          Click the line (or pick it under <strong>Cant and toe at</strong> in the 3D toolbar) to
          set the new <strong>Cant</strong> (−20° to 20°), <strong>Toe</strong> and{' '}
          <strong>Transition</strong> distance. The shaded band in the Profile view shows how
          gradually the blade eases into the new angle with zero creases.
        </p>
      </Section>

      <Section id="taper" title="Thickness taper">
        <p>
          The Thickness pane shows how thick your fin is at its thickest point from base (bottom) to
          tip (top), exaggerated 4× sideways so small tweaks are easy to see. The curve follows your
          orange thickness path all the way up the fin — thinning out the top half gives you a
          livelier, flexier tip, while keeping it fuller adds drive and stiffness.
        </p>
        <p>
          Use <strong>Base thickness</strong> to scale the whole taper uniformly, and{' '}
          <strong>Min thickness</strong> to set the thinnest allowed edge or tip thickness (shown by
          the dashed orange line, down to {mm(FIN_MIN_THICKNESS)}).
        </p>
      </Section>

      <Section id="flex" title="Flex &amp; stiffness">
        <p>
          Click <strong>Flex / Stiffness</strong> in the top bar to see how your fin will actually
          bend and twist under surfing loads — and dial in the exact feel you want before you cut or
          print anything.
        </p>
        <HelpFigure
          src="/images/help/flex-stiffness.png"
          alt="Flex and stiffness analysis dialog showing a G10 fin deflection heatmap, tip flex and wash-out twist readouts, material selector and thickness tuning controls"
          caption="Simulate bend and tip twist for your chosen material and weave, then auto-tune the thickness to hit your target stiffness."
        />
        <Terms>
          <Term name="1. Lateral load">
            Slide between light cruising (7.5 kg), everyday turns (15 kg) and heavy rail carves (25
            kg) to test how far the tip deflects and whether it twists into wash-out (smoothly
            spilling load) or wash-in.
          </Term>
          <Term name="2. Target stiffness">
            Pick how stiff or flexy you want the fin to feel (in kg per 10 mm of tip bend). Not sure
            what number suits your surfing? Open the built-in{' '}
            <strong>Surfer weight / power reference chart</strong> right below the slider.
          </Term>
          <Term name="3. Material &amp; weave">
            Choose from real fin materials — G10 fibreglass, woven or UD carbon, linen phenolic,
            bamboo, honeycomb, polycarbonate, or 3D-printed PLA/PETG/carbon-nylon — and test 90/0°
            vs 45° weave orientation (or let the app recommend the best angle).
          </Term>
          <Term name="4. Auto-tune geometry">
            Choose whether to adjust the <strong>Whole thickness</strong> or only the{' '}
            <strong>Tip taper (keep root)</strong>, preview the tuned fin live, and click{' '}
            <strong>Apply</strong> to update your design in one step (fully undoable).
          </Term>
        </Terms>
      </Section>

      <Section id="base" title="Fin tabs &amp; bases">
        <p>
          Pick the fin system you&apos;re building for using the <strong>Tab</strong> dropdown in
          the 3D controls. Switching tabs automatically repositions your fin onto the new base.
        </p>
        <Terms>
          <Term name={FIN_BASE_LABEL['futures-side']}>
            The standard {mm(side.height)} deep Futures side tab ({mm(side.length)} ×{' '}
            {mm(side.thickness)}) with cant built into the fin and four rounded weight-saving holes
            ({mm(FUTURES_TAB_HOLES.length)} × {mm(FUTURES_TAB_HOLES.height)}).
          </Term>
          <Term name={FIN_BASE_LABEL['futures-centre']}>
            The shallower {mm(centre.height)} deep Futures tab used for centre and quad-rear fins,
            with four {mm(FUTURES_TAB_HOLES.length)} × {mm(FUTURES_TAB_HOLES.centreHeight)} rounded
            weight-saving holes.
          </Term>
          <Term name={FIN_BASE_LABEL['futures-canard']}>
            The compact {mm(canard.length)} × {mm(canard.height)} × {mm(canard.thickness)} Futures
            Twinzer canard tab with cant built into the blade and two rounded weight-saving holes.
          </Term>
          <Term name={FIN_BASE_LABEL['fcs-single']}>
            A simple {mm(FCS_SINGLE_TAB.length)} × {mm(FCS_SINGLE_TAB.height)} ×{' '}
            {mm(FCS_SINGLE_TAB.thickness)} single plug tab for small canards or trailers. Cant is
            set by the plug in the board, so cant is locked at 0°.
          </Term>
          <Term name={FIN_BASE_LABEL['fcs-1']}>
            Classic twin tabs ({mm(FCS1_BASE.tabLength)} × {mm(FCS1_BASE.height)} ×{' '}
            {mm(FCS1_BASE.thickness)}, spaced {mm(FCS1_BASE.gap)} apart with{' '}
            {mm(FCS1_BASE.cornerRadius)} rounded bottom corners). Fits FCS 1 and FCS II plugs. Cant
            comes from the plugs, and both tabs must stay tucked under the fin base.
          </Term>
          <Term name={FIN_BASE_LABEL['us-box']}>
            Longboard single-fin box head: {mm(US_BOX_HEAD.height)} deep,{' '}
            {mm(US_BOX_HEAD.thickness)} thick and {mm(US_BOX_HEAD.minLength)}–
            {mm(US_BOX_HEAD.maxLength)} long, complete with the front 8-32 screw hole (
            {mm(US_BOX_HEAD.screwRadius * 2)}) and rear pin sweep. Slides forward/back along the
            base; no cant or toe.
          </Term>
          <Term name={FIN_BASE_LABEL.gbox}>
            Legacy GBOX base ({mm(GBOX_TAB.length)} × {mm(GBOX_TAB.height)} ×{' '}
            {mm(GBOX_TAB.thickness)}) with the {mm(GBOX_TAB.notchRadius * 2)} bottom notch (
            {mm(gboxNotchHeight())} deep). Note: the two small side screw grooves aren&apos;t
            included in the 3D export — cut those after machining or printing.
          </Term>
          <Term name={FIN_BASE_LABEL.modii}>
            Click-in Modii base ({mm(MODII_TAB.length)} × {mm(MODII_TAB.height)} ×{' '}
            {mm(MODII_TAB.thickness)}) with front U-slot, dual pockets, three through-holes and side
            dimples ({mm(MODII_TAB.dimpleRadius * 2)} × {mm(MODII_TAB.dimpleDepth)}). Aligns from
            the leading edge; cant is set by the box.
          </Term>
        </Terms>
      </Section>

      <Section id="tab" title="Position, cant &amp; toe">
        <p>
          New fins start rear-aligned on their tab — flat inside faces sit flush with the tab edge,
          and symmetric foils sit centred. Use the controls under the 3D view (or keyboard
          shortcuts) to fine-tune placement:
        </p>
        <Terms>
          <Term
            name={`Nudge (${shortcutKeys('fin-nudge-forward')} ${shortcutKeys('fin-nudge-back')} ${shortcutKeys('fin-nudge-left')} ${shortcutKeys('fin-nudge-right')})`}
          >
            Slide the blade forward, back, left or right on the tab. Helpful if a heavily cambered
            inside face starts overhanging the tab edge.
          </Term>
          <Term name="Cant">
            Sets how far the blade leans outboard (0° to {FIN_MAX_CANT}°). Used on Futures side and
            quad-rear fins; locked at 0° on centre fins and plug-canted boxes.
          </Term>
          <Term name="Toe">
            Twists the blade on its tab (±{FIN_MAX_TOE}°) in quarter-degree clicks — great for
            correcting a crooked fin box without re-glassing. Positive toe turns the leading edge
            inward toward the stringer (mirrored automatically for left/right pairs). Hit{' '}
            <strong>View from above</strong> to sight down the blade against the box centreline.
          </Term>
        </Terms>
      </Section>

      <Section id="analysis" title="3D &amp; section analysis">
        <p>
          Drag to orbit the 3D fin, right-drag to pan, and scroll to zoom. Click{' '}
          <strong>Analysis</strong> at the top left of the 3D pane to inspect the actual milled
          surface before you export.
        </p>
        <HelpFigure
          src="/images/help/section-analysis.png"
          alt="3D view in the large pane with Analysis turned on, displaying both vertical and horizontal translucent section planes cutting yellow outlines through the fin with thickness readouts"
          caption="Turn on Vertical and Horizontal planes in 3D Analysis to check chord length and exact thickness anywhere on the blade."
        />
        <Terms>
          <Term name="Vertical slice">
            A front-to-back cutting plane controlled by the bottom slider. Reads how far back from
            the leading edge you are, blade height, and maximum thickness at that station.
          </Term>
          <Term name="Horizontal slice">
            A height-level cutting plane controlled by the right-hand slider. Shows the true foil
            cross-section along with height, chord and thickness readouts.
          </Term>
          <Term name="Zebra stripes">
            Wraps glossy black-and-white reflection bands across the fin — just like checking car
            bodywork under strip lights. Smooth, flowing stripes mean a fair surface; sharp kinks or
            broken lines flag a bump or crease.
          </Term>
        </Terms>
        <p>
          You can combine all three at once, and hit <strong>Reset view</strong> anytime to snap the
          camera back to home.
        </p>
      </Section>

      <Section id="colours" title="Colour key">
        <p>
          Colours stay consistent across every view so you always know what you&apos;re grabbing:
        </p>
        <Terms>
          <Term name="Cyan">Profile outline, outside foil face, and active/selected items.</Term>
          <Term name="Violet">Inside foil face.</Term>
          <Term name="Pink">Control section lines.</Term>
          <Term name="Pale grey">Cant lines.</Term>
          <Term name="Green">Base foil and Tip foil sweep lines.</Term>
          <Term name="Amber / Orange">
            Thickness curve and thickness path (bright orange also flags limits and warnings like
            rear clearance or a tight CNC panel).
          </Term>
          <Term name="Red">An error that needs fixing before you can export.</Term>
          <Term name="Slate">
            Guides, labels, analysis planes, and a CNC panel the fin fits in.
          </Term>
        </Terms>
      </Section>

      <Section id="rules" title="Built-in guardrails">
        <p>
          OpenFinShaper stops you from accidentally dragging a fin into an unbuildable shape. If an
          imported file breaks a rule, a red chip pops up in the bottom-right corner — click it to
          see what needs fixing.
        </p>
        <Terms>
          <Term name="Front overhang">
            On Futures tabs, the leading edge can extend at most {mm(FIN_MAX_FRONT_OVERHANG)} past
            the front of the tab so it clears the grub screw.
          </Term>
          <Term name="Raised rear">
            Futures fins rock in rear-first (about {deg(rearClearance('side').tilt)} on a side tab,{' '}
            {deg(rearClearance('centre').tilt)} on a centre tab). If your outline runs behind the
            tab, keep the underside above the dashed orange clearance line so the fin still fits
            into the box.
          </Term>
          <Term name="Minimum thickness">
            No part of the fin goes thinner than {mm(FIN_MIN_THICKNESS)} (configurable up to{' '}
            {mm(FIN_MIN_THICKNESS_LIMITS.max)} in the Thickness toolbar) so CAD exports stay solid
            and safe. Exports can optionally thicken edges further (see{' '}
            <a href="#export">Export min</a>).
          </Term>
          <Term name="Clean geometry">
            The leading and trailing edges must rise cleanly to a single tip, and the inside and
            outside foil faces can never cross over each other.
          </Term>
        </Terms>
      </Section>

      <Section id="files" title="Saving &amp; pairs">
        <p>
          Your fin autosaves in your browser as you work, so refreshing or closing the tab
          won&apos;t lose anything — and the whole app works offline. Hit <strong>Save</strong> (
          {shortcutKeys('save')}) to download a <code>.fin.json</code> project file, and{' '}
          <strong>Open…</strong> to load one back in.
        </p>
        <p>
          In Chrome and Edge on desktop, every Save and Export dialog lets you pick a working folder
          with <strong>Choose folder…</strong> so files land straight where you want them. Other
          browsers save to your standard Downloads folder.
        </p>
        <p>
          <strong>Exporting left &amp; right pairs:</strong> for side, quad-rear or canard fins,
          tick <strong>Left and right fin (two files)</strong> at the bottom of the{' '}
          <strong>Export ▾</strong> menu. Every Save or Export will automatically generate both the
          left and mirrored right fin (for example <code>fin-side-left</code> and{' '}
          <code>fin-side-right</code>).
        </p>
      </Section>

      <Section id="panel" title="CNC panel fit &amp; nesting">
        <p>
          If you&apos;re CNC-machining fins out of G10 or fibreglass sheets, panel thickness limits
          both the blade and the tab — especially once cant leans the blade sideways. Set your sheet
          thickness in <a href="#settings">File settings</a> and OpenFinShaper checks the whole 3D
          fin automatically.
        </p>
        <HelpFigure
          src="/images/help/panel-fit.png"
          alt="3D Panel fit view showing a canted fin tilted 5.1 degrees inside a thin rectangular CNC panel outline"
          caption="Panel fit swings behind the fin so you can see immediately whether blade and tab fit inside your G10 sheet. Click Fit to panel to find the thinnest tilt angle automatically."
        />
        <p>
          Click <strong>Panel fit</strong> in the 3D controls to look edge-on along the sheet: the
          bounding box turns slate grey when everything fits, or orange if the fin sticks out. Hit{' '}
          <strong>Fit to panel</strong> to automatically tilt and rotate the fin for the thinnest
          possible sheet — this only adjusts the machining pose and never alters your fin&apos;s
          shape.
        </p>
        <p>
          <strong>Machining multiple fins from one sheet:</strong> click{' '}
          <strong>Set up fins in panel</strong> in the top bar. Pick a folder of{' '}
          <code>.fin.json</code> files (or add the current fin), set your cutter diameter (
          <strong>2D tool cut width</strong>) and sheet depth, then choose a mode:
        </p>
        <HelpFigure
          src="/images/help/panel-setup.png"
          alt="Set up fins in panel dialog showing four nested surfboard fins tightly arranged inside a 339 by 225 by 10 mm panel with Export STEP button"
          caption="Load a folder of fins to calculate the smallest sheet you need, or fill an existing sheet with matched pairs — then export one CNC-ready multi-solid STEP file."
        />
        <Terms>
          <Term name="Calculate panel size">
            Finds the smallest sheet dimensions needed to cut your chosen fin collection.
          </Term>
          <Term name="Recommend fins to fill panel">
            Enter the size of a sheet you already have on hand and let OpenFinShaper pack it full of
            matched left/right pairs (<strong>All pairs</strong>) or pairs plus single fillers (
            <strong>Pairs + odd fins</strong>) to minimise waste.
          </Term>
          <Term name="Export STEP">
            Writes a single multi-solid <code>.step</code> file with every fin already tilted and
            positioned inside the sheet thickness (Z = 0 to panel depth), ready for Fusion 360 or
            your CAM package. You can also save the layout as a <code>.finpanel.json</code> file.
          </Term>
        </Terms>
      </Section>

      <Section id="import" title="Importing drawings &amp; ghosts">
        <p>
          Already have a template drawn in Illustrator, Inkscape or another CAD app? Open the{' '}
          <strong>Open…</strong> menu to import shapes directly, or drop a ghost image behind the
          canvas to trace by eye.
        </p>
        <Terms>
          <Term name="Ghost reference">
            Click the little ghost icon at the top left of the Profile or Foil view to load a
            semi-transparent SVG or image behind your fin. Right-drag anywhere to move it, drag the
            corner dot to scale it, and click <strong>×</strong> when you&apos;re done. Ghosts are
            purely visual and never get saved or exported.
          </Term>
          <Term name="Import vector outline / foil">
            Loads SVG or uncompressed EPS curves directly as editable points and handles. Just tell
            the dialog whether your drawing faces left or right and OpenFinShaper flips it if
            needed. Resize an imported outline to fit your tab using the{' '}
            <a href="#outline">Scale tool</a>.
          </Term>
          <Term name="Import profile from fin…">
            Copies just the outline from another <code>.fin.json</code> file while keeping your
            current tab, foils, cant and thickness — handy for turning a centre fin template into
            matching side fins.
          </Term>
        </Terms>
      </Section>

      <Section id="settings" title="File settings">
        <p>
          Click the gear icon in the top right to open <strong>File settings</strong>. Changes take
          effect immediately and stay remembered in your browser (panel thickness is also saved
          inside each fin file).
        </p>
        <Terms>
          <Term name="Units &amp; grid">
            Switch between millimetres and fractional inches (down to 1/16&quot; — you can type
            fractions like <code>3/8</code> or <code>1 1/4</code> directly into any box). Exports
            are always written in millimetres. Set the profile grid to <strong>Auto</strong> or lock
            it to a fixed spacing.
          </Term>
          <Term name="Panel thickness">
            Your CNC sheet thickness (leave blank if you&apos;re not checking{' '}
            <a href="#panel">Panel fit</a>).
          </Term>
          <Term name="Export min &amp; core defaults">
            Sets your preferred edge thickness for exports and default laminate thickness for{' '}
            <a href="#export">Core exports</a>.
          </Term>
        </Terms>
      </Section>

      <Section id="export" title="Exporting for CNC &amp; 3D print">
        <p>
          Hit the bright <strong>Export ▾</strong> button in the top bar whenever you&apos;re ready
          to build. Everything is generated right on your computer — your fin files are never
          uploaded to a server.
        </p>
        <Terms>
          <Term name="STEP for CNC">
            True smooth NURBS surfaces in millimetres. The blade and tab export as two clean solids
            meeting at the base — just run Combine / Join in Fusion 360 (or your CAM software)
            before toolpathing.
          </Term>
          <Term name="STL for 3D printing">
            A high-resolution triangle mesh in millimetres, ready to drop straight into OrcaSlicer,
            PrusaSlicer, Bambu Studio or Cura.
          </Term>
          <Term name="Core to laminate over…">
            Going to 3D-print a core and vacuum-bag fibreglass or unidirectional carbon over it?
            Choose <strong>Core to laminate over…</strong> and enter your laminate thickness per
            face (one ply of 200 gsm uni carbon is roughly 0.20–0.25 mm) plus which faces
            you&apos;re skinning (outside, inside or both). OpenFinShaper shrinks those faces inward
            so the finished laminated fin lands right on your target thickness, and exports a{' '}
            <code>-core</code> STEP or STL file. Tick <strong>Include the tab</strong> if
            you&apos;re wrapping laminate down over the base so the tab still slides into the box.
          </Term>
          <Term name="Export min">
            Set in <a href="#settings">File settings</a> ({mm(FIN_EXPORT_MIN_THICKNESS.default)} by
            default, adjustable from {mm(FIN_EXPORT_MIN_THICKNESS.min)} to{' '}
            {mm(FIN_EXPORT_MIN_THICKNESS.max)}). Thickens thin edges and tips only in the exported
            file — great for 3D printers that struggle with razor-thin trailing edges. For CNC work
            where you want exact designed edges, lower it to {mm(FIN_MIN_THICKNESS)}.
          </Term>
          <Term name="Profile as SVG">
            Exports a true-size 2D outline drawing in millimetres (leading edge on the left) for
            laser cutting, templates or vector editors.
          </Term>
        </Terms>
        <p>
          If a red warning is showing in the status bar, fix that issue first to unlock 3D exports
          (SVG profiles can always be exported). Curious about what analytics the site collects? See{' '}
          <Link to="/privacy">Privacy</Link>.
        </p>
      </Section>
    </DocsPage>
  );
}
