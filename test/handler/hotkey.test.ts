import { HotkeyHandler } from '../../src/handler/core/hotkey';

class MockHTMLElement {
  public hidden = false;
  public isContentEditable = false;
  constructor(public tagName = 'BODY') {}
  closest(): null { return null; }
  getAttribute(): null { return null; }
}

const body = new MockHTMLElement();
let activeDialogs: MockHTMLElement[] = [];
(globalThis as any).HTMLElement = MockHTMLElement;
(globalThis as any).document = {
  body,
  querySelectorAll: () => activeDialogs,
};

describe('HotkeyHandler physical alert shortcuts', () => {
  let handler: HotkeyHandler;
  let tvManager: any;
  let keyConfig: any;
  let modifierConfig: any;

  const keyEvent = (overrides: Partial<KeyboardEvent> = {}): KeyboardEvent =>
    ({
      code: 'KeyX',
      key: 'q',
      repeat: false,
      isComposing: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      target: body,
      preventDefault: jest.fn(),
      stopImmediatePropagation: jest.fn(),
      ...overrides,
    }) as unknown as KeyboardEvent;

  beforeEach(() => {
    activeDialogs = [];
    tvManager = { isSwiftKeysEnabled: jest.fn().mockReturnValue(true) };
    keyConfig = {
      executeDirectAction: jest.fn().mockReturnValue(false),
      executeToolbarAction: jest.fn().mockReturnValue(false),
      executeTimeframeAction: jest.fn().mockReturnValue(false),
      executeOrderAction: jest.fn().mockReturnValue(false),
      executeFlagAction: jest.fn().mockReturnValue(false),
      executeUtilityAction: jest.fn().mockReturnValue(false),
    };
    modifierConfig = {
      executeCtrlAction: jest.fn(),
      executeShiftAction: jest.fn(),
      executeAltAction: jest.fn(),
    };
    handler = new HotkeyHandler(
      {
        isModifierKeyPressed: jest.fn().mockReturnValue(false),
        isDoubleKey: jest.fn(),
        hasModifierKey: (event: KeyboardEvent) => event.ctrlKey || event.shiftKey || event.altKey,
        getModifierType: (event: KeyboardEvent) => event.ctrlKey ? 'ctrl' : event.shiftKey ? 'shift' : event.altKey ? 'alt' : null,
      } as any,
      keyConfig,
      modifierConfig,
      tvManager,
      { focusCommandInput: jest.fn() } as any
    );
  });

  test.each([false, true])('routes direct events independent of Swift (enabled: %s)', (enabled) => {
    tvManager.isSwiftKeysEnabled.mockReturnValue(enabled);
    const event = keyEvent();
    handler.handleDirectKeyDown(event);
    expect(keyConfig.executeDirectAction).toHaveBeenCalledTimes(1);
    expect(keyConfig.executeDirectAction).toHaveBeenCalledWith(event);
  });

  test.each([
    ['repeat', { repeat: true }],
    ['composition', { isComposing: true }],
    ['editable target', { target: new MockHTMLElement('INPUT') }],
    ['contenteditable', { target: Object.assign(new MockHTMLElement('DIV'), { isContentEditable: true }) }],
    ['modified', { ctrlKey: true }],
    ['shift modified', { shiftKey: true }],
    ['alt modified', { altKey: true }],
    ['meta modified', { metaKey: true }],
  ])('passes through %s', (_name, eventOverrides) => {
    const event = keyEvent(eventOverrides as Partial<KeyboardEvent>);
    handler.handleDirectKeyDown(event);
    expect(keyConfig.executeDirectAction).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
  });

  test('unrelated physical key passes direct routing untouched and follows ordinary routing', () => {
    keyConfig.executeToolbarAction.mockReturnValue(true);
    const captureEvent = keyEvent({ code: 'KeyE', key: 'e' });
    handler.handleDirectKeyDown(captureEvent);
    expect(keyConfig.executeDirectAction).toHaveBeenCalledTimes(1);
    expect(keyConfig.executeDirectAction).toHaveBeenCalledWith(captureEvent);
    expect(captureEvent.preventDefault).not.toHaveBeenCalled();
    expect(captureEvent.stopImmediatePropagation).not.toHaveBeenCalled();
    expect(keyConfig.executeToolbarAction).not.toHaveBeenCalled();

    const documentEvent = keyEvent({ code: 'KeyE', key: 'e', currentTarget: document as unknown as EventTarget });
    handler.handleKeyDown(documentEvent);
    expect(keyConfig.executeToolbarAction).toHaveBeenCalledWith('e');
    expect(documentEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(keyConfig.executeDirectAction).toHaveBeenCalledTimes(1);
  });

  test('passes through an open dialog', () => {
    activeDialogs = [new MockHTMLElement('DIV')];
    const event = keyEvent();
    handler.handleDirectKeyDown(event);
    expect(keyConfig.executeDirectAction).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
  });

  test('preserves modified shortcut routing', () => {
    handler.handleKeyDown(keyEvent({ code: 'KeyE', key: 'e', ctrlKey: true }));
    expect(modifierConfig.executeCtrlAction).toHaveBeenCalledWith('e', expect.anything());
    handler.handleKeyDown(keyEvent({ code: 'KeyX', key: 'q', shiftKey: true }));
    expect(modifierConfig.executeShiftAction).toHaveBeenCalledWith('q', expect.anything());
    expect(keyConfig.executeDirectAction).not.toHaveBeenCalled();
  });
});
