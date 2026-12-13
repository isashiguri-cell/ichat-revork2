import tkinter as tk
import math

class ModernCalculator:
    def __init__(self, root):
        self.root = root
        self.root.title("CyberCalc Pro")
        self.root.geometry("540x460")
        self.root.resizable(False, False)
        self.root.configure(bg="#11111b")

        self.expression = ""
        self.history = []

        self.build_ui()
        self.bind_keys()

    def build_ui(self):
        # Левая панель (сам калькулятор)
        left_frame = tk.Frame(self.root, bg="#11111b", padx=12, pady=12)
        left_frame.pack(side="left", fill="both", expand=True)

        # Строка текущего выражения (мелкая)
        self.sub_label = tk.Label(
            left_frame, text="", anchor="e", bg="#181825", fg="#a6adc8",
            font=("Consolas", 12), padx=12, pady=4
        )
        self.sub_label.pack(fill="x")

        # Главный экран вывода
        self.display_var = tk.StringVar(value="0")
        self.display = tk.Entry(
            left_frame, textvariable=self.display_var, justify="right",
            bg="#181825", fg="#00f3ff", bd=0, font=("Consolas", 26, "bold"),
            readonlybackground="#181825", state="readonly"
        )
        self.display.pack(fill="x", ipady=12, pady=(0, 12))

        # Сетка кнопок (5 строк x 5 колонок)
        buttons = [
            ["C", "(", ")", "⌫", "/"],
            ["7", "8", "9", "*", "√"],
            ["4", "5", "6", "-", "^"],
            ["1", "2", "3", "+", "%"],
            ["±", "0", ".", "=", ""]
        ]

        grid_frame = tk.Frame(left_frame, bg="#11111b")
        grid_frame.pack(fill="both", expand=True)

        for r, row in enumerate(buttons):
            grid_frame.rowconfigure(r, weight=1)
            for c, char in enumerate(row):
                if not char:
                    continue
                grid_frame.columnconfigure(c, weight=1)

                # Цвета кнопок по назначению
                if char == "=":
                    bg_col, fg_col = "#00f3ff", "#11111b"
                    colspan = 2
                elif char in ("C", "⌫"):
                    bg_col, fg_col = "#f38ba8", "#11111b"
                    colspan = 1
                elif char in ("/", "*", "-", "+", "^", "√", "%", "(", ")"):
                    bg_col, fg_col = "#313244", "#f9e2af"
                    colspan = 1
                else:
                    bg_col, fg_col = "#1e1e2e", "#cdd6f4"
                    colspan = 1

                btn = tk.Button(
                    grid_frame, text=char, bg=bg_col, fg=fg_col,
                    activebackground="#45475a", activeforeground="white",
                    bd=0, font=("Segoe UI", 14, "bold"), cursor="hand2",
                    command=lambda ch=char: self.on_button(ch)
                )
                btn.grid(row=r, column=c, columnspan=colspan, sticky="nsew", padx=3, pady=3)

        # Правая панель (История)
        right_frame = tk.Frame(self.root, bg="#181825", width=170, padx=10, pady=12)
        right_frame.pack(side="right", fill="y")
        right_frame.pack_propagate(False)

        tk.Label(
            right_frame, text="ИСТОРИЯ", bg="#181825", fg="#89b4fa",
            font=("Segoe UI", 11, "bold")
        ).pack(anchor="w", pady=(0, 8))

        self.hist_listbox = tk.Listbox(
            right_frame, bg="#11111b", fg="#cdd6f4", bd=0,
            selectbackground="#313244", font=("Consolas", 11), highlightthickness=0
        )
        self.hist_listbox.pack(fill="both", expand=True)
        self.hist_listbox.bind("<<ListboxSelect>>", self.use_history)

        tk.Button(
            right_frame, text="Очистить историю", bg="#313244", fg="#a6adc8",
            bd=0, font=("Segoe UI", 9), cursor="hand2", pady=6,
            command=self.clear_history
        ).pack(fill="x", pady=(8, 0))

    def bind_keys(self):
        self.root.bind("<Key>", self.on_key_press)

    def on_key_press(self, event):
        k = event.keysym
        ch = event.char
        if ch in "0123456789+-*/.()%":
            self.on_button(ch)
        elif ch == "^":
            self.on_button("^")
        elif k in ("Return", "KP_Enter"):
            self.on_button("=")
        elif k == "BackSpace":
            self.on_button("⌫")
        elif k == "Escape":
            self.on_button("C")

    def on_button(self, char):
        if char == "C":
            self.expression = ""
            self.sub_label.config(text="")
            self.display_var.set("0")

        elif char == "⌫":
            self.expression = self.expression[:-1]
            self.display_var.set(self.expression or "0")

        elif char == "±":
            if self.expression.startswith("-"):
                self.expression = self.expression[1:]
            elif self.expression:
                self.expression = "-" + self.expression
            self.display_var.set(self.expression or "0")

        elif char == "√":
            try:
                val = self.safe_eval(self.expression or self.display_var.get())
                if val < 0:
                    raise ValueError
                res = round(math.sqrt(val), 8)
                res = int(res) if res == int(res) else res
                self.add_to_history(f"√({val})", res)
                self.expression = str(res)
                self.display_var.set(self.expression)
            except Exception:
                self.display_var.set("Ошибка")
                self.expression = ""

        elif char == "=":
            if not self.expression:
                return
            try:
                res = self.safe_eval(self.expression)
                res = round(res, 10)
                res = int(res) if res == int(res) else res
                self.sub_label.config(text=self.expression + " =")
                self.add_to_history(self.expression, res)
                self.expression = str(res)
                self.display_var.set(self.expression)
            except ZeroDivisionError:
                self.display_var.set("Деление на 0")
                self.expression = ""
            except Exception:
                self.display_var.set("Ошибка")
                self.expression = ""

        else:
            if self.display_var.get() in ("Ошибка", "Деление на 0"):
                self.expression = ""
            self.expression += char
            self.display_var.set(self.expression)

    def safe_eval(self, expr):
        # Заменяем визуальные символы на математические операторы Python
        clean = expr.replace("^", "**").replace("%", "/100")
        allowed = set("0123456789+-*/.() ")
        if not set(clean).issubset(allowed):
            raise ValueError("Недопустимый ввод")
        return eval(clean, {"__builtins__": None}, {})

    def add_to_history(self, expr, res):
        item = f"{expr} = {res}"
        self.history.insert(0, str(res))
        self.hist_listbox.insert(0, item)

    def use_history(self, event):
        sel = self.hist_listbox.curselection()
        if sel:
            val = self.history[sel[0]]
            self.expression += val
            self.display_var.set(self.expression)

    def clear_history(self):
        self.history.clear()
        self.hist_listbox.delete(0, tk.END)

if __name__ == "__main__":
    root = tk.Tk()
    app = ModernCalculator(root)
    root.mainloop()
