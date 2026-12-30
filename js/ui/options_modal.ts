import MicroModal from 'micromodal';
import {
    ACTION_OPTION,
    BOOLEAN_OPTION,
    LABEL_OPTION,
    SELECT_OPTION,
    TEXT_OPTION,
    RADIO_OPTION,
    Option,
    OptionSection,
    Options,
    SelectOption,
    RadioOption,
    SLIDER_OPTION,
    SliderOption,
} from '../options';
import { SCREEN_DEBUG_GRID, SCREEN_SCANLINE, SCREEN_SMOOTH } from './screen';

type OptionsPanelId = 'screen' | 'audio' | 'joystick' | 'system' | 'network';

const PANEL_EDGE_MARGIN = 5;

const SECTION_PANEL: Record<string, OptionsPanelId> = {
    'Render Mode': 'screen',
    Screen: 'screen',
    Audio: 'audio',
    Joystick: 'joystick',
    Type: 'system',
    'CPU Speed': 'system',
    Card: 'network',
    Address: 'network',
    Web: 'network',
};

const PANEL_IDS: Record<OptionsPanelId, string> = {
    screen: 'options-panel-screen',
    audio: 'options-panel-audio',
    joystick: 'options-panel-joystick',
    system: 'options-panel-system',
    network: 'options-panel-network',
};

// Canonical top-to-bottom order of panels within the dock.
const PANEL_ORDER: OptionsPanelId[] = [
    'screen',
    'joystick',
    'network',
    'audio',
    'system',
];

// Pixels the pointer must travel before a docked panel pops out for dragging.
const DRAG_THRESHOLD = 4;

// CSS pixels from the right or bottom edge that snap a panel back to the dock.
const REDOCK_ZONE = 72;

type DragState = {
    panel: HTMLElement;
    offsetX: number;
    offsetY: number;
    pointerId: number;
    startX: number;
    startY: number;
    started: boolean;
    wasMinimized: boolean;
};

export class OptionsModal {
    private dragState: DragState | null = null;
    private resizeState: {
        pointerId: number;
        startX: number;
        startY: number;
        width: number;
        height: number;
    } | null = null;
    private interactionsReady = false;

    constructor(private options: Options) {
        this.setupPanelInteractions();
    }

    private getModal(): HTMLElement | null {
        return document.getElementById('options-modal');
    }

    private getDock(): HTMLElement | null {
        return document.getElementById('options-dock');
    }

    private getPanelElement(id: OptionsPanelId): HTMLElement | null {
        return document.getElementById(PANEL_IDS[id]);
    }

    private panelIdOf(panel: HTMLElement): OptionsPanelId | null {
        for (const id of PANEL_ORDER) {
            if (PANEL_IDS[id] === panel.id) {
                return id;
            }
        }
        return null;
    }

    private isFloating(panel: HTMLElement): boolean {
        return panel.dataset.floating === 'true';
    }

    private getPanelBody(id: OptionsPanelId): HTMLElement | null {
        const panel = document.getElementById(PANEL_IDS[id]);
        if (!panel) {
            return null;
        }
        return (
            panel.querySelector<HTMLElement>('.options-panel-body') ?? panel
        );
    }

    private getPanels(): Record<OptionsPanelId, HTMLElement | null> {
        return {
            screen: this.getPanelBody('screen'),
            audio: this.getPanelBody('audio'),
            joystick: this.getPanelBody('joystick'),
            system: this.getPanelBody('system'),
            network: this.getPanelBody('network'),
        };
    }

    private renderActionButton(option: Option): HTMLButtonElement {
        const { name, label } = option;
        const button = document.createElement('button');
        button.type = 'button';
        button.id = name;
        button.className = 'options-action';
        if (name === 'emulator_pause') {
            button.textContent = document.body.classList.contains(
                'apple2-paused'
            )
                ? 'Run'
                : 'Pause';
        } else {
            button.textContent = label;
        }
        button.addEventListener('click', () => {
            this.options.setOption(name, true);
        });
        return button;
    }

    private renderSection(section: OptionSection): HTMLElement {
        const { name, options } = section;
        const block = document.createElement('div');
        block.className = 'options-section';

        const skipSectionHeader =
            name === 'Joystick' ||
            name === 'Audio' ||
            name === 'Card' ||
            name === 'Address' ||
            name === 'Web';
        const listOptions: Option[] = [];

        if (!skipSectionHeader) {
            const headerRow = document.createElement('div');
            headerRow.className = 'options-section-header';
            const header = document.createElement('h3');
            header.textContent = name;
            headerRow.appendChild(header);

            for (const option of options) {
                if (name === 'CPU Speed' && option.type === ACTION_OPTION) {
                    headerRow.appendChild(this.renderActionButton(option));
                } else {
                    listOptions.push(option);
                }
            }
            block.appendChild(headerRow);
        } else {
            listOptions.push(...options);
        }

        const list = document.createElement('ul');
        for (let i = 0; i < listOptions.length; i++) {
            const option = listOptions[i];
            const next = listOptions[i + 1];
            // Drawn on the B/W + MONO row of the palette group.
            if (option.name === SCREEN_DEBUG_GRID) {
                continue;
            }
            if (
                option.name === SCREEN_SCANLINE &&
                next?.name === SCREEN_SMOOTH &&
                next.type === BOOLEAN_OPTION
            ) {
                list.appendChild(this.renderCheckboxPair(option, next));
                i++;
                continue;
            }
            list.appendChild(this.renderOption(option));
        }
        block.appendChild(list);

        return block;
    }

    private renderCheckboxInLabel(
        option: Option,
        onChange: (evt: InputEvent & { target: HTMLInputElement }) => void
    ): HTMLLabelElement {
        const { name, label } = option;
        const labelElement = document.createElement('label');
        labelElement.className = 'options-checkbox-pair__item';

        const inputElement = document.createElement('input');
        const checked = this.options.getOption(name) as boolean;
        inputElement.setAttribute('type', 'checkbox');
        inputElement.checked = checked;
        inputElement.id = name;
        inputElement.addEventListener('change', onChange);

        labelElement.appendChild(inputElement);
        labelElement.appendChild(document.createTextNode(label));
        return labelElement;
    }

    private renderCheckboxPair(
        left: Option,
        right: Option
    ): HTMLLIElement {
        const onChange = (evt: InputEvent & { target: HTMLInputElement }) => {
            this.options.setOption(evt.target.id, evt.target.checked);
        };

        const listItem = document.createElement('li');
        listItem.className = 'options-checkbox-pair';

        listItem.appendChild(this.renderCheckboxInLabel(left, onChange));
        listItem.appendChild(this.renderCheckboxInLabel(right, onChange));
        return listItem;
    }

    private renderOption(option: Option): HTMLLIElement {
        const { name, label, type } = option;
        const onInput = (evt: InputEvent & { target: HTMLInputElement }) => {
            if (
                [
                    'accelerator_toggle',
                    'scanlines_slide',
                    'half_pixel_shift_slide',
                    'sound_volume',
                ].includes(evt.target.id)
            ) {
                this.options.setOption(name, Number(evt.target.value));
            }
        };
        const onChange = (evt: InputEvent & { target: HTMLInputElement }) => {
            const { target } = evt;
            switch (type) {
                case BOOLEAN_OPTION:
                    this.options.setOption(name, target.checked);
                    break;
                default:
                    this.options.setOption(name, target.value);
            }
        };

        const listItem = document.createElement('li');

        if (type === LABEL_OPTION) {
            listItem.className = 'options-subheading';
            listItem.textContent = label;
            return listItem;
        }

        if (type === ACTION_OPTION) {
            listItem.appendChild(this.renderActionButton(option));
            return listItem;
        }

        let element: HTMLElement;
        switch (type) {
            case BOOLEAN_OPTION:
                {
                    const inputElement = document.createElement('input');
                    const checked = this.options.getOption(name) as boolean;
                    inputElement.setAttribute('type', 'checkbox');
                    inputElement.checked = checked;
                    element = inputElement;
                }
                break;
            case SELECT_OPTION:
                {
                    const selectOption = option as SelectOption;
                    const selectElement = document.createElement('select');
                    const selected = this.options.getOption(name) as string;
                    for (const value of selectOption.values) {
                        const optionElement = document.createElement('option');
                        optionElement.value = value.value;
                        optionElement.textContent = value.name;
                        optionElement.selected = value.value === selected;
                        selectElement.appendChild(optionElement);
                    }
                    element = selectElement;
                }
                break;
            case RADIO_OPTION:
                {
                    const radioOption = option as RadioOption;
                    const selected = this.options.getOption(name) as string;
                    const container = document.createElement('span');
                    container.classList.add('radio-group');
                    if (name === 'gl_canvas' || name === 'palette') {
                        container.classList.add('radio-group--inline');
                    }
                    const appendRadio = (
                        parent: HTMLElement,
                        value: RadioOption['values'][number]
                    ) => {
                        const radioLabel = document.createElement('label');
                        radioLabel.className = 'radio-option';
                        const radioElement = document.createElement('input');
                        radioElement.setAttribute('type', 'radio');
                        radioElement.setAttribute('name', name);
                        radioElement.value = value.value;
                        radioElement.checked = value.value === String(selected);
                        radioElement.addEventListener('change', onChange);
                        const text = document.createElement('span');
                        text.className = 'radio-option__text';
                        const title = document.createElement('span');
                        title.className = 'radio-option__title';
                        title.textContent = value.name;
                        text.appendChild(title);
                        if (value.hint) {
                            const hint = document.createElement('span');
                            hint.className = 'radio-option__hint';
                            hint.textContent = value.hint;
                            text.appendChild(hint);
                        }
                        radioLabel.appendChild(radioElement);
                        radioLabel.appendChild(text);
                        parent.appendChild(radioLabel);
                    };
                    if (name === 'palette') {
                        // CRT / RGB / GREY on the first row, B/W / MONO / DEBUG on the second.
                        const rows = [
                            radioOption.values.slice(0, 3),
                            radioOption.values.slice(3),
                        ];
                        rows.forEach((values, index) => {
                            const row = document.createElement('span');
                            row.className = 'radio-group__row';
                            for (const value of values) {
                                appendRadio(row, value);
                            }
                            if (index === rows.length - 1) {
                                const debug =
                                    this.options.getOptions()[SCREEN_DEBUG_GRID];
                                if (debug) {
                                    row.appendChild(
                                        this.renderCheckboxInLabel(
                                            debug,
                                            (evt) => {
                                                this.options.setOption(
                                                    evt.target.id,
                                                    evt.target.checked
                                                );
                                            }
                                        )
                                    );
                                }
                            }
                            container.appendChild(row);
                        });
                    } else {
                        for (const value of radioOption.values) {
                            appendRadio(container, value);
                        }
                    }
                    container.id = name;
                    listItem.appendChild(container);
                    return listItem;
                }
            case TEXT_OPTION:
                {
                    const inputElement = document.createElement('input');
                    inputElement.setAttribute('type', 'text');
                    inputElement.value = String(
                        this.options.getOption(name) ?? ''
                    );
                    element = inputElement;
                }
                break;
            case SLIDER_OPTION:
                {
                    const selectOption = option as SliderOption;
                    const inputElement = document.createElement('input');
                    const value = this.options.getOption(name) as number;
                    inputElement.setAttribute('type', 'range');
                    inputElement.setAttribute(
                        'min',
                        selectOption.min?.toString() || '0'
                    );
                    inputElement.setAttribute(
                        'max',
                        selectOption.max?.toString() || '100'
                    );
                    inputElement.setAttribute(
                        'step',
                        selectOption.step?.toString() || '1'
                    );
                    inputElement.value = value.toString();
                    element = inputElement;
                }
                break;
            default: {
                const inputElement = document.createElement('input');
                const value = this.options.getOption(name) as string;
                inputElement.value = value;
                element = inputElement;
            }
        }
        element.id = name;
        element.addEventListener('input', onInput);
        element.addEventListener('change', onChange);
        listItem.appendChild(element);
        const labelElement = document.createElement('label');

        if (name == 'accelerator_toggle') {
            const value = this.options.getOption(
                'accelerator_toggle'
            ) as string;
            labelElement.textContent = `${value} mHz`;
        } else if (name == 'scanlines_slide') {
            const value = this.options.getOption('scanlines_slide') as number;
            labelElement.textContent = `Alpha: ${value}`;
            const disabled = !this.options.getOption(
                'show_scanlines'
            ) as boolean;
            (element as HTMLInputElement).disabled = disabled;
        } else if (name == 'half_pixel_shift_slide') {
            const value = this.options.getOption(
                'half_pixel_shift_slide'
            ) as number;
            labelElement.textContent = `${value}`;//Shift:
            const disabled = !this.options.getOption(
                'half_pixel_shift'
            ) as boolean;
            (element as HTMLInputElement).disabled = disabled;
        } else if (name == 'sound_volume') {
            const value = this.options.getOption('sound_volume') as number;
            labelElement.textContent = `Volume: ${value.toFixed(1)}`;
            const disabled = !this.options.getOption('enable_sound') as boolean;
            (element as HTMLInputElement).disabled = disabled;
        } else {
            labelElement.textContent = label;
        }

        labelElement.setAttribute('for', name);
        listItem.appendChild(labelElement);

        if (name === 'scanlines_slide' || name === 'sound_volume') {
            listItem.classList.add('options-slider-row');
        }

        return listItem;
    }

    private getScaleFactor(): number {
        const value = getComputedStyle(document.documentElement)
            .getPropertyValue('--scale-factor')
            .trim();
        const scale = parseFloat(value);
        return Number.isFinite(scale) && scale > 0 ? scale : 1;
    }

    private setPanelMinimized(
        panel: HTMLElement,
        minimized: boolean,
        layout = true
    ) {
        if (minimized) {
            panel.classList.add('options-panel--minimized');
        } else {
            panel.classList.remove('options-panel--minimized');
        }
        const title =
            panel.querySelector('.options-panel-drag-handle .options-panel-title')
                ?.textContent ?? '';
        const expandLabel = `Expand ${title} panel`;
        const minimizeLabel = `Minimize ${title} panel`;
        const btn = panel.querySelector<HTMLButtonElement>(
            '.options-panel-minimize'
        );
        if (btn) {
            btn.textContent = minimized ? '+' : '−';
            btn.setAttribute(
                'aria-label',
                minimized ? expandLabel : minimizeLabel
            );
            btn.setAttribute('aria-expanded', String(!minimized));
        }
        const toggleBtn = panel.querySelector<HTMLButtonElement>(
            '.options-panel-toggle'
        );
        if (toggleBtn) {
            toggleBtn.setAttribute(
                'aria-label',
                minimized ? expandLabel : minimizeLabel
            );
            toggleBtn.setAttribute('aria-expanded', String(!minimized));
        }
        if (layout) {
            this.syncMinimizedPanelWidths();
            this.layoutKeyboardPanel();
        }
    }

    /**
     * Collapsed dock tabs share one width: the widest of their own headers.
     * The open tab keeps the full panel width.
     */
    private syncMinimizedPanelWidths() {
        const minimized: HTMLElement[] = [];
        for (const id of PANEL_ORDER) {
            const panel = this.getPanelElement(id);
            if (
                !panel ||
                panel.classList.contains('options-panel--hidden') ||
                this.isFloating(panel)
            ) {
                continue;
            }
            panel.style.width = '';
            if (panel.classList.contains('options-panel--minimized')) {
                minimized.push(panel);
            }
        }
        const keyboard = document.getElementById('options-panel-keyboard');
        if (
            keyboard &&
            !keyboard.classList.contains('options-panel--hidden') &&
            keyboard.classList.contains('options-panel--minimized') &&
            keyboard.parentElement?.id === 'options-emulator-row'
        ) {
            keyboard.style.width = '';
            minimized.push(keyboard);
        }
        let max = 0;
        for (const panel of minimized) {
            max = Math.max(max, panel.offsetWidth);
        }
        if (max <= 0) {
            return;
        }
        const width = `${max}px`;
        for (const panel of minimized) {
            panel.style.width = width;
        }
    }

    private clearPanelInlineLayout(panel: HTMLElement) {
        panel.style.left = '';
        panel.style.top = '';
        panel.style.right = '';
        panel.style.bottom = '';
        panel.style.width = '';
        panel.style.maxWidth = '';
        panel.style.boxSizing = '';
        panel.style.height = '';
    }

    /**
     * Returns every panel to the dock in canonical order, clears any floating
     * state, and leaves them all minimized.
     */
    private resetPanelLayout() {
        this.collapseKeyboardPanel();
        const dock = this.getDock();
        for (const id of PANEL_ORDER) {
            const panel = this.getPanelElement(id);
            if (!panel) {
                continue;
            }
            panel.classList.remove(
                'options-panel--hidden',
                'options-panel--floating'
            );
            this.clearPanelInlineLayout(panel);
            delete panel.dataset.floating;
            // Re-appending in PANEL_ORDER restores the docked stacking order.
            // The Emulator panel lives in a row with the keyboard shortcut,
            // so the row, not the panel, is what the dock stacks.
            if (dock) {
                const row = document.getElementById('options-emulator-row');
                if (id === 'system' && row) {
                    row.appendChild(panel);
                    dock.appendChild(row);
                } else {
                    dock.appendChild(panel);
                }
            }
            this.setPanelMinimized(panel, true);
        }
    }

    /** Collapsed keyboard tab sits in the row beside Emulator. */
    private dockKeyboardPanel(panel: HTMLElement) {
        const row = document.getElementById('options-emulator-row');
        const system = document.getElementById('options-panel-system');
        if (row && panel.parentElement !== row) {
            row.insertBefore(panel, system);
        }
        panel.style.position = '';
        panel.style.left = '';
        panel.style.top = '';
        panel.style.width = '';
        panel.style.height = '';
        panel.style.maxWidth = '';
        panel.style.minWidth = '';
        panel.style.right = '';
        panel.style.bottom = '';
        panel.style.zIndex = '';
        panel.style.boxSizing = '';
        panel.classList.remove('options-panel--floating', 'options-keyboard-full');
        delete panel.dataset.floating;
        delete panel.dataset.keyboardSized;
        this.clearKeyboardSize(panel);
        this.placeDockForKeyboard();
    }

    /**
     * Expanded keyboard covers the screen to the left of the settings column.
     */
    private expandKeyboardPanel(panel: HTMLElement) {
        const modal = this.getModal();
        const dock = this.getDock();
        if (!modal || !dock) {
            return;
        }
        if (panel.parentElement !== modal) {
            modal.appendChild(panel);
        }
        panel.classList.remove('options-panel--floating');
        delete panel.dataset.floating;
        const margin = 4;
        const gap = 6;
        const fullWidth = panel.dataset.keyboardFull === '1';
        // Measure the dock at the bottom first. A full-width keyboard then
        // lifts the settings stack so its bottom sits on the keyboard.
        dock.style.bottom = '';
        const width = fullWidth
            ? Math.max(160, modal.clientWidth - margin * 2)
            : Math.max(160, dock.offsetLeft - margin - gap);
        panel.style.position = 'absolute';
        panel.style.boxSizing = 'border-box';
        panel.style.left = `${margin}px`;
        panel.style.top = 'auto';
        panel.style.bottom = `${margin}px`;
        panel.style.width = `${width}px`;
        panel.style.height = 'auto';
        panel.style.maxWidth = 'none';
        panel.style.minWidth = '0';
        panel.style.right = 'auto';
        panel.style.zIndex = '2';
        panel.classList.toggle('options-keyboard-full', fullWidth);
        delete panel.dataset.keyboardSized;
        this.clearKeyboardSize(panel);
        this.syncKeyboardFullscreenButton(panel);
        this.placeDockForKeyboard();
        if (fullWidth) {
            this.fitFullscreenKeyboard(panel);
            this.placeDockForKeyboard();
        }
    }

    /**
     * Full-width keys grow with the panel. Shrink the keyboard if the
     * settings stack above it would otherwise run off the top of the screen.
     */
    private fitFullscreenKeyboard(panel: HTMLElement) {
        const modal = this.getModal();
        const dock = this.getDock();
        if (!modal || !dock) {
            return;
        }
        const close = modal.querySelector<HTMLElement>('.options-close');
        const minTop = close ? close.offsetTop + close.offsetHeight + 6 : 38;
        const maxHeight = Math.max(
            120,
            modal.clientHeight - 4 - 6 - dock.offsetHeight - minTop
        );
        if (panel.offsetHeight > maxHeight) {
            panel.style.height = `${maxHeight}px`;
            this.fitKeyboardKeys(panel);
        }
    }

    private keyboardWantsFullWidth(panel: HTMLElement): boolean {
        return panel.dataset.keyboardFull === '1';
    }

    private syncKeyboardFullscreenButton(panel: HTMLElement) {
        const button = panel.querySelector<HTMLButtonElement>(
            '.options-keyboard-fullscreen'
        );
        if (!button) {
            return;
        }
        const on = this.keyboardWantsFullWidth(panel);
        button.setAttribute('aria-pressed', String(on));
        button.title = on ? 'Keyboard on the left' : 'Full width keyboard';
        button.setAttribute(
            'aria-label',
            on ? 'Keyboard on the left' : 'Full width keyboard'
        );
    }

    private toggleKeyboardFullscreen(panel: HTMLElement) {
        const on = !this.keyboardWantsFullWidth(panel);
        if (on) {
            panel.dataset.keyboardFull = '1';
            // An open panel above a full-width keyboard leaves too little
            // height, so collapse every other docked panel first.
            for (const id of PANEL_ORDER) {
                const other = this.getPanelElement(id);
                if (
                    other &&
                    !other.classList.contains('options-panel--hidden') &&
                    !this.isFloating(other) &&
                    !other.classList.contains('options-panel--minimized')
                ) {
                    this.setPanelMinimized(other, true, false);
                }
            }
        } else {
            delete panel.dataset.keyboardFull;
        }
        panel.classList.remove('options-panel--floating');
        delete panel.dataset.floating;
        delete panel.dataset.keyboardSized;
        this.syncKeyboardFullscreenButton(panel);
        this.setPanelMinimized(panel, false);
    }

    /**
     * Settings tabs stay bottom-aligned. When the keyboard is full width,
     * that bottom edge is the top of the keyboard.
     */
    private placeDockForKeyboard() {
        const dock = this.getDock();
        const keyboard = document.getElementById('options-panel-keyboard');
        if (!dock) {
            return;
        }
        const keyboardOpen =
            !!keyboard &&
            !keyboard.classList.contains('options-panel--hidden') &&
            !keyboard.classList.contains('options-panel--minimized') &&
            !this.isFloating(keyboard);
        if (
            keyboardOpen &&
            keyboard &&
            this.keyboardWantsFullWidth(keyboard)
        ) {
            dock.style.bottom = `${4 + keyboard.offsetHeight + 6}px`;
        } else {
            dock.style.bottom = '';
        }
    }

    private collapseKeyboardPanel() {
        const panel = document.getElementById('options-panel-keyboard');
        if (!panel) {
            return;
        }
        panel.classList.remove(
            'options-panel--hidden',
            'options-panel--floating'
        );
        this.setPanelMinimized(panel, true);
    }

    private layoutKeyboardPanel() {
        const panel = document.getElementById('options-panel-keyboard');
        if (!panel || panel.classList.contains('options-panel--hidden')) {
            return;
        }
        if (panel.classList.contains('options-panel--minimized')) {
            panel.classList.remove('options-panel--floating');
            delete panel.dataset.floating;
            if (panel.parentElement?.id !== 'options-emulator-row') {
                this.dockKeyboardPanel(panel);
                this.syncMinimizedPanelWidths();
            }
            this.placeDockForKeyboard();
            return;
        }
        if (this.isFloating(panel)) {
            if (!panel.classList.contains('options-panel--minimized')) {
                if (!panel.dataset.keyboardSized) {
                    panel.style.width = '360px';
                    panel.style.height = '210px';
                    panel.style.maxWidth = 'none';
                    panel.dataset.keyboardSized = '1';
                }
                this.fitKeyboardKeys(panel);
            }
            this.placeDockForKeyboard();
            return;
        }
        this.expandKeyboardPanel(panel);
    }

    /** Drops the explicit key size used while the keyboard is floating. */
    private clearKeyboardSize(panel: HTMLElement) {
        const board = panel.querySelector<HTMLElement>('#options-keyboard');
        if (!board) {
            return;
        }
        board.classList.remove('is-sized');
        board.style.removeProperty('--key-unit');
        board.querySelectorAll<HTMLElement>('.key').forEach((key) => {
            key.style.flex = '';
            key.style.width = '';
            key.style.height = '';
        });
    }

    /**
     * Sizes every key to a square that fits the floating panel.
     * Wider keys keep their relative width.
     */
    private fitKeyboardKeys(panel: HTMLElement) {
        const board = panel.querySelector<HTMLElement>('#options-keyboard');
        const body = panel.querySelector<HTMLElement>('.options-panel-body');
        if (!board || !body) {
            return;
        }
        board.classList.add('is-sized');
        const rows = [...board.querySelectorAll<HTMLElement>('.row')];
        if (!rows.length) {
            return;
        }
        const bodyStyle = getComputedStyle(body);
        const availW =
            body.clientWidth -
            parseFloat(bodyStyle.paddingLeft) -
            parseFloat(bodyStyle.paddingRight);
        const availH =
            body.clientHeight -
            parseFloat(bodyStyle.paddingTop) -
            parseFloat(bodyStyle.paddingBottom);
        let widest = { units: 1, gaps: 0 };
        rows.forEach((row) => {
            const keys = [...row.querySelectorAll<HTMLElement>('.key')];
            let units = 0;
            keys.forEach((key) => {
                if (!key.dataset.grow) {
                    const grow = parseFloat(getComputedStyle(key).flexGrow);
                    key.dataset.grow = String(
                        Number.isFinite(grow) && grow > 0 ? grow : 1
                    );
                }
                units += parseFloat(key.dataset.grow);
            });
            if (units > widest.units) {
                widest = { units, gaps: Math.max(0, keys.length - 1) };
            }
        });
        const unitW = (availW - widest.gaps * 3) / widest.units;
        const unitH = (availH - (rows.length - 1) * 4) / rows.length;
        const unit = Math.max(14, Math.min(unitW, unitH));
        board.style.setProperty('--key-unit', `${unit}px`);
        // Each row spans the same width, so the first and last keys line up.
        rows.forEach((row) => {
            const keys = [...row.querySelectorAll<HTMLElement>('.key')];
            let units = 0;
            keys.forEach((key) => {
                units += parseFloat(key.dataset.grow || '1');
            });
            const gaps = Math.max(0, keys.length - 1) * 3;
            const inner = Math.max(0, availW - gaps);
            let used = 0;
            keys.forEach((key, index) => {
                const grow = parseFloat(key.dataset.grow || '1');
                const wide =
                    index === keys.length - 1
                        ? Math.max(0, inner - used)
                        : (inner * grow) / units;
                used += wide;
                key.style.flex = `0 0 ${wide}px`;
                key.style.width = `${wide}px`;
                key.style.height = `${unit}px`;
            });
        });
    }

    private onKeyboardResizeMove = (evt: PointerEvent) => {
        const resize = this.resizeState;
        const panel = document.getElementById('options-panel-keyboard');
        const modal = this.getModal();
        if (!resize || !panel || !modal || evt.pointerId !== resize.pointerId) {
            return;
        }
        const scale = this.getScaleFactor();
        const width = Math.max(
            220,
            Math.min(
                resize.width + (evt.clientX - resize.startX) / scale,
                modal.clientWidth - 8
            )
        );
        const height = Math.max(
            150,
            Math.min(
                resize.height + (evt.clientY - resize.startY) / scale,
                modal.clientHeight - 8
            )
        );
        panel.style.width = `${width}px`;
        panel.style.height = `${height}px`;
        panel.style.maxWidth = 'none';
        panel.dataset.keyboardSized = '1';
        this.fitKeyboardKeys(panel);
    };

    private onKeyboardResizeUp = (evt: PointerEvent) => {
        if (!this.resizeState || evt.pointerId !== this.resizeState.pointerId) {
            return;
        }
        document.removeEventListener('pointermove', this.onKeyboardResizeMove);
        document.removeEventListener('pointerup', this.onKeyboardResizeUp);
        document.removeEventListener('pointercancel', this.onKeyboardResizeUp);
        this.resizeState = null;
    };

    /** Width shared by the collapsed tabs, measured before a drag changes one. */
    private shortTabWidth(except?: HTMLElement): number {
        const tabs = document.querySelectorAll<HTMLElement>(
            '#options-dock .options-panel--minimized'
        );
        for (const tab of tabs) {
            if (tab !== except && tab.offsetWidth > 0) {
                return tab.offsetWidth;
            }
        }
        if (
            except?.classList.contains('options-panel--minimized') &&
            except.offsetWidth > 0
        ) {
            return except.offsetWidth;
        }
        return 132;
    }

    /** Pops a panel out and collapses it to a short tab for the drag. */
    private beginPanelDrag(panel: HTMLElement) {
        const modal = this.getModal();
        if (!modal || !this.dragState) {
            return;
        }
        this.dragState.wasMinimized = panel.classList.contains(
            'options-panel--minimized'
        );
        const width = this.shortTabWidth(panel);
        this.anchorPanelForDrag(panel);
        if (panel.parentElement !== modal) {
            modal.appendChild(panel);
        }
        this.setPanelMinimized(panel, true, false);
        // Measure this header on its own. The keyboard has an extra button, so
        // the shared tab width would clip its close button.
        panel.style.width = '';
        panel.style.maxWidth = 'none';
        const dragWidth = Math.max(width, panel.offsetWidth);
        panel.style.width = `${dragWidth}px`;
        panel.style.maxWidth = `${dragWidth}px`;
        panel.style.height = 'auto';
        panel.style.boxSizing = 'border-box';
        if (panel.id === 'options-panel-keyboard') {
            delete panel.dataset.keyboardFull;
            this.syncKeyboardFullscreenButton(panel);
            this.placeDockForKeyboard();
        }
    }

    /** Returns a floating panel to its canonical slot in the dock. */
    private redock(panel: HTMLElement) {
        const dock = this.getDock();
        if (!dock) {
            return;
        }
        const id = this.panelIdOf(panel);
        const idx = id ? PANEL_ORDER.indexOf(id) : -1;
        let before: HTMLElement | null = null;
        for (let i = idx + 1; i < PANEL_ORDER.length; i++) {
            const sibling = this.getPanelElement(PANEL_ORDER[i]);
            const anchor =
                sibling?.parentElement?.id === 'options-emulator-row'
                    ? sibling.parentElement
                    : sibling;
            if (anchor && anchor.parentElement === dock) {
                before = anchor;
                break;
            }
        }
        panel.classList.remove('options-panel--floating');
        delete panel.dataset.floating;
        this.clearPanelInlineLayout(panel);
        const row = document.getElementById('options-emulator-row');
        if (id === 'system' && row) {
            row.appendChild(panel);
            dock.insertBefore(row, before);
        } else {
            dock.insertBefore(panel, before);
        }

        // Now that it is docked again, re-enforce the accordion: if it came
        // back expanded, minimize the other docked panels.
        if (!panel.classList.contains('options-panel--minimized')) {
            this.expandPanel(panel);
        } else {
            this.syncMinimizedPanelWidths();
        }
    }

    /** True when the panel is near the right edge or the bottom edge. */
    private isOverDock(panel: HTMLElement): boolean {
        const modal = this.getModal();
        if (!modal) {
            return false;
        }
        const rect = panel.getBoundingClientRect();
        const modalRect = modal.getBoundingClientRect();
        const scale = this.getScaleFactor();
        const edge = REDOCK_ZONE * scale;
        const nearRight = rect.right > modalRect.right - edge;
        const nearBottom = rect.bottom > modalRect.bottom - edge;
        return nearRight || nearBottom;
    }

    private anchorPanelForDrag(panel: HTMLElement) {
        if (panel.dataset.floating === 'true') {
            return;
        }
        const modal = this.getModal();
        if (!modal) {
            return;
        }
        const scale = this.getScaleFactor();
        const rect = panel.getBoundingClientRect();
        const modalRect = modal.getBoundingClientRect();
        const left = (rect.left - modalRect.left) / scale;
        const top = (rect.top - modalRect.top) / scale;

        panel.style.right = 'auto';
        panel.style.bottom = 'auto';
        panel.style.height = 'auto';
        panel.style.left = `${left}px`;
        panel.style.top = `${top}px`;
        panel.dataset.floating = 'true';
        panel.classList.add('options-panel--floating');
    }

    private clampPanelPosition(
        left: number,
        top: number,
        panelW: number,
        panelH: number,
        modalW: number,
        modalH: number
    ) {
        const margin = PANEL_EDGE_MARGIN;
        const maxLeft = Math.max(margin, modalW - panelW - margin);
        const maxTop = Math.max(margin, modalH - panelH - margin);
        let minTop = margin;
        if (panelH > modalH - margin * 2) {
            minTop = modalH - panelH - margin;
        }
        return {
            left: Math.max(margin, Math.min(left, maxLeft)),
            top: Math.max(minTop, Math.min(top, maxTop)),
        };
    }

    private movePanel(panel: HTMLElement, clientX: number, clientY: number) {
        const modal = this.getModal();
        const drag = this.dragState;
        if (!modal || !drag) {
            return;
        }
        const scale = this.getScaleFactor();
        const modalRect = modal.getBoundingClientRect();
        const panelW = panel.offsetWidth;
        const panelH = panel.offsetHeight;
        const modalW = modal.clientWidth;
        const modalH = modal.clientHeight;

        let left = (clientX - drag.offsetX - modalRect.left) / scale;
        let top = (clientY - drag.offsetY - modalRect.top) / scale;

        const clamped = this.clampPanelPosition(
            left,
            top,
            panelW,
            panelH,
            modalW,
            modalH
        );

        panel.style.left = `${clamped.left}px`;
        panel.style.top = `${clamped.top}px`;
    }

    private onPointerMove = (evt: PointerEvent) => {
        const drag = this.dragState;
        if (!drag || evt.pointerId !== drag.pointerId) {
            return;
        }
        if (!drag.started) {
            const dx = evt.clientX - drag.startX;
            const dy = evt.clientY - drag.startY;
            if (Math.hypot(dx, dy) < DRAG_THRESHOLD) {
                return;
            }
            drag.started = true;
            // First real movement pops a docked panel out into the modal.
            this.beginPanelDrag(drag.panel);
        }
        evt.preventDefault();
        this.movePanel(drag.panel, evt.clientX, evt.clientY);
    };

    private onPointerUp = (evt: PointerEvent) => {
        const drag = this.dragState;
        if (!drag || evt.pointerId !== drag.pointerId) {
            return;
        }
        document.removeEventListener('pointermove', this.onPointerMove);
        document.removeEventListener('pointerup', this.onPointerUp);
        document.removeEventListener('pointercancel', this.onPointerUp);
        if (drag.started && this.isFloating(drag.panel) && this.isOverDock(drag.panel)) {
            const panel = drag.panel;
            if (panel.id === 'options-panel-keyboard') {
                if (drag.wasMinimized) {
                    this.dockKeyboardPanel(panel);
                    this.syncMinimizedPanelWidths();
                } else {
                    panel.classList.remove('options-panel--floating');
                    delete panel.dataset.floating;
                    this.setPanelMinimized(panel, false);
                }
            } else {
                this.setPanelMinimized(panel, drag.wasMinimized, false);
                this.redock(panel);
            }
        }
        if (drag.started) {
            this.layoutKeyboardPanel();
        }
        this.dragState = null;
    };

    /**
     * Expands a panel. Docked panels behave as an accordion: expanding one
     * minimizes the other docked panels. Floating panels expand independently.
     */
    private expandPanel(panel: HTMLElement) {
        if (panel.id === 'options-panel-keyboard') {
            this.setPanelMinimized(panel, false);
            return;
        }
        if (!this.isFloating(panel)) {
            for (const id of PANEL_ORDER) {
                const other = this.getPanelElement(id);
                if (other && other !== panel && !this.isFloating(other)) {
                    this.setPanelMinimized(other, true);
                }
            }
        }
        this.setPanelMinimized(panel, false);
    }

    private togglePanelMinimized(panel: HTMLElement) {
        if (panel.classList.contains('options-panel--minimized')) {
            this.expandPanel(panel);
        } else {
            this.setPanelMinimized(panel, true);
        }
    }

    private closePanel(panel: HTMLElement) {
        panel.classList.add('options-panel--hidden');
        if (panel.id === 'options-panel-keyboard') {
            panel.classList.add('options-panel--minimized');
            delete panel.dataset.keyboardFull;
            this.syncKeyboardFullscreenButton(panel);
            this.dockKeyboardPanel(panel);
        }
        const modal = this.getModal();
        const visiblePanels = modal?.querySelectorAll(
            '.options-panel:not(.options-panel--hidden)'
        );
        if (!visiblePanels?.length) {
            this.closeModal();
        } else {
            this.syncMinimizedPanelWidths();
            this.layoutKeyboardPanel();
        }
    }

    private setupPanelInteractions() {
        if (this.interactionsReady) {
            return;
        }
        const modal = this.getModal();
        if (!modal) {
            return;
        }

        modal.addEventListener('pointerdown', (evt) => {
            const target = evt.target as HTMLElement;
            const resizeHandle = target.closest('.options-keyboard-resize');
            if (resizeHandle) {
                const panel = document.getElementById('options-panel-keyboard');
                if (!panel || panel.classList.contains('options-panel--minimized')) {
                    return;
                }
                evt.preventDefault();
                evt.stopPropagation();
                this.resizeState = {
                    pointerId: evt.pointerId,
                    startX: evt.clientX,
                    startY: evt.clientY,
                    width: panel.offsetWidth,
                    height: panel.offsetHeight,
                };
                document.addEventListener('pointermove', this.onKeyboardResizeMove);
                document.addEventListener('pointerup', this.onKeyboardResizeUp);
                document.addEventListener('pointercancel', this.onKeyboardResizeUp);
                return;
            }
            if (
                target.closest('.options-panel-close') ||
                target.closest('.options-panel-minimize') ||
                target.closest('.options-panel-toggle')
            ) {
                return;
            }
            const dragHandle = target.closest('.options-panel-drag-handle');
            if (!dragHandle) {
                return;
            }
            const panel = dragHandle.closest(
                '.options-panel'
            ) as HTMLElement | null;
            if (!panel || panel.classList.contains('options-panel--hidden')) {
                return;
            }
            evt.preventDefault();
            const rect = panel.getBoundingClientRect();
            this.dragState = {
                panel,
                offsetX: evt.clientX - rect.left,
                offsetY: evt.clientY - rect.top,
                pointerId: evt.pointerId,
                startX: evt.clientX,
                startY: evt.clientY,
                started: false,
                wasMinimized: panel.classList.contains('options-panel--minimized'),
            };
            document.addEventListener('pointermove', this.onPointerMove);
            document.addEventListener('pointerup', this.onPointerUp);
            document.addEventListener('pointercancel', this.onPointerUp);
        });

        modal.addEventListener('click', (evt) => {
            const target = evt.target as HTMLElement;
            const fullscreenBtn = target.closest('.options-keyboard-fullscreen');
            if (fullscreenBtn) {
                evt.stopPropagation();
                const panel = fullscreenBtn.closest(
                    '.options-panel'
                ) as HTMLElement | null;
                if (panel) {
                    this.toggleKeyboardFullscreen(panel);
                }
                return;
            }
            const minimizeBtn = target.closest('.options-panel-minimize');
            if (minimizeBtn) {
                evt.stopPropagation();
                const panel = minimizeBtn.closest(
                    '.options-panel'
                ) as HTMLElement | null;
                if (panel) {
                    this.togglePanelMinimized(panel);
                }
                return;
            }
            const toggleZone = target.closest('.options-panel-toggle');
            if (toggleZone) {
                evt.stopPropagation();
                const panel = toggleZone.closest(
                    '.options-panel'
                ) as HTMLElement | null;
                if (panel) {
                    this.togglePanelMinimized(panel);
                }
                return;
            }
            const closeBtn = target.closest('.options-panel-close');
            if (!closeBtn) {
                return;
            }
            evt.stopPropagation();
            const panel = closeBtn.closest('.options-panel') as HTMLElement | null;
            if (panel) {
                this.closePanel(panel);
            }
        });

        this.interactionsReady = true;
    }

    openModal = () => {
        const panels = this.getPanels();
        if (!panels.screen) {
            console.error('Cannot find options panel containers');
            return;
        }

        this.resetPanelLayout();
        this.setupPanelInteractions();

        for (const panel of Object.values(panels)) {
            if (panel) {
                panel.innerHTML = '';
            }
        }

        for (const section of this.options.getSections()) {
            const panelId = SECTION_PANEL[section.name] ?? 'system';
            panels[panelId]?.appendChild(this.renderSection(section));
        }

        // Open the Emulator panel by default; the rest stay minimized.
        const systemPanel = this.getPanelElement('system');
        if (systemPanel) {
            this.expandPanel(systemPanel);
        }

        const pauseBtn = document.getElementById('emulator_pause');
        if (pauseBtn) {
            const paused = document.body.classList.contains('apple2-paused');
            pauseBtn.textContent = paused ? 'Run' : 'Pause';
        }

        document.dispatchEvent(new Event('apple2:options-open'));
        MicroModal.show('options-modal');
        this.syncMinimizedPanelWidths();
        void document.fonts?.ready.then(() => {
            if (this.isOpen()) {
                this.syncMinimizedPanelWidths();
            }
        });
    };

    closeModal = () => {
        MicroModal.close('options-modal');
    };

    isOpen = () => {
        return (
            document
                .getElementById('options-modal')
                ?.classList.contains('is-open') ?? false
        );
    };

    toggleModal = () => {
        if (this.isOpen()) {
            this.closeModal();
        } else {
            this.openModal();
        }
    };
}
