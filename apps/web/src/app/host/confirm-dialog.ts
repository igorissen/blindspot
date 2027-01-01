import {
  afterNextRender,
  Component,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';

let nextId = 0;

/**
 * The Host Console's confirm, for an action that can't be undone (#127): a modal `alertdialog`
 * centred over the dimmed page, its question as `heading`, what the action does as its content, then
 * Cancel and the coral confirm button named `confirmLabel`. Focus moves to Cancel when it opens and
 * Tab stays inside it; once it closes, focus goes back to `returnFocus`, or else to what had it
 * before. Esc is the page's to handle: it closes the confirm as Cancel does. It takes its colours and
 * fonts from the Host Console's frame, so it opens only inside it.
 */
@Component({
  selector: 'bs-confirm-dialog',
  styleUrl: './host-shared.css',
  template: `
    <div
      #dialog
      role="alertdialog"
      aria-modal="true"
      class="dialog"
      [attr.aria-labelledby]="id + '-heading'"
      [attr.aria-describedby]="id + '-what'"
      (keydown.tab)="keepFocusInside($event)"
      (keydown.shift.tab)="keepFocusInside($event)"
    >
      <p class="heading" [id]="id + '-heading'">
        <strong>{{ heading() }}</strong>
      </p>
      <p class="what" [id]="id + '-what'"><ng-content /></p>
      <div class="buttons">
        <button type="button" class="pill" (click)="cancelled.emit()">Cancel</button>
        <button type="button" class="pill confirm" (click)="confirmed.emit()">
          {{ confirmLabel() }}
        </button>
      </div>
    </div>
  `,
  styles: `
    :host {
      position: fixed;
      inset: 0;
      z-index: 4;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 32px;
      background: rgb(10 2 24 / 72%);
    }

    .dialog {
      box-sizing: border-box;
      width: 100%;
      max-width: 460px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding: 28px;
      border-radius: 24px;
      background: var(--raised);
      border: 2px solid var(--coral);
      box-shadow: 0 24px 60px rgb(0 0 0 / 60%);
    }

    .heading {
      margin: 0;
      font-family: var(--display);
      font-size: 22px;
      line-height: 1.2;
    }

    .heading strong {
      font-weight: 800;
    }

    .what {
      margin: 0;
      font-size: 17px;
      line-height: 1.5;
      color: var(--muted);
    }

    .buttons {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 6px;
    }

    .confirm {
      border-color: var(--coral);
      background: var(--coral);
      color: var(--stage);
    }
  `,
})
export class ConfirmDialog {
  /** The question the Host answers, such as "End the Session?". */
  readonly heading = input.required<string>();
  /** The confirm button's label, such as "Yes, end it". */
  readonly confirmLabel = input.required<string>();
  /** Where focus goes once the confirm closes, if not back to what had it before. */
  readonly returnFocus = input<HTMLElement | undefined>();
  readonly confirmed = output();
  readonly cancelled = output();

  protected readonly id = `confirm-${nextId++}`;
  private readonly document = inject(DOCUMENT);
  private readonly dialog = viewChild.required<ElementRef<HTMLElement>>('dialog');

  constructor() {
    const focusedBefore = this.document.activeElement;
    afterNextRender(() => this.buttons()[0].focus());
    inject(DestroyRef).onDestroy(() => {
      const target = this.returnFocus() ?? focusedBefore;
      if (target instanceof HTMLElement && target.isConnected) target.focus();
    });
  }

  /** Tab from the last button goes to the first, and Shift+Tab from the first to the last. */
  protected keepFocusInside(event: Event): void {
    const buttons = this.buttons();
    const [first, last] = [buttons[0], buttons[buttons.length - 1]];
    const backwards = event instanceof KeyboardEvent && event.shiftKey;
    const edge = backwards ? first : last;
    if (
      this.document.activeElement !== edge &&
      this.dialog().nativeElement.contains(this.document.activeElement)
    )
      return;
    event.preventDefault();
    (backwards ? last : first).focus();
  }

  private buttons(): HTMLButtonElement[] {
    return [...this.dialog().nativeElement.querySelectorAll('button')];
  }
}
