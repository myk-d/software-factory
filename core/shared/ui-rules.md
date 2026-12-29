# UI rules — web interfaces

Follow these whenever you build or change a web interface. **The project's design system wins:** its components, tokens, radii, spacing and patterns (and a linked design) override any rule here. These rules fill the gaps it leaves.

## Shape and spacing

- Scale the corner radius to the component's size; components of the same type share one radius.
- Inner radius = outer radius minus the gap between them (never below 0).
- Don't make every button and tag a pill.
- Spacing scale: 4, 8, 12, 16, 24, 32, 48 px (or the project's tokens for them).
- Spacing inside a group is smaller than spacing between groups.
- Text never crowds an edge; no large empty areas without a purpose.

## Layout and hierarchy

- Headings, body text, icons and buttons align to a shared grid.
- One icon style, one stroke weight, one icon-to-text gap.
- Menu levels show through indentation.
- Not every card gets the same size and visual weight.
- Each section has one clear focal point; don't bold everything.
- Secondary text is muted but readable: contrast at least 4.5:1.
- Key numbers are emphasized and aligned consistently (tabular figures, same alignment).

## Color and decoration

- No blue-purple gradients or glow effects by default.
- No colored background behind every icon.
- No cards nested in cards, no redundant borders.
- Shadows soft and subtle.
- Never signal state with color alone: add text or an icon.

## Product identity

- Choose the style from what the product is for, not from a generic template.
- Don't invent data or features: placeholders say they are placeholders, and the UI shows only what the AC and the code provide.
- Branding, typography and interaction patterns stay consistent with the existing screens.

## Verification before delivery

1. Open the changed page in a browser and take screenshots at **375, 768 and 1440 px** wide.
2. Check: corner radius, spacing, alignment, focal points, decoration, information density, color, responsiveness, product identity.
3. Fix what's wrong and take new screenshots.
4. Report what you checked and what you fixed. No browser available (or the app isn't running) → say so plainly; never claim the visual check passed.
