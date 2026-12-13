"use strict";

const resultElement = document.getElementById("result");
const expressionElement = document.getElementById("expression");
const messageElement = document.getElementById("message");
const buttons = [...document.querySelectorAll("button[data-action]")];
const symbols = { "+": "+", "-": "−", "*": "×", "/": "÷" };

let input = "0";
let firstOperand = null;
let operator = null;
let replaceInput = false;
let lastOperation = null;
let expression = "";
let error = "";

function format(value) {
  const text = String(value);
  if (text.includes("e")) return text.replace(".", ",");

  const [integer, fraction] = text.split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
  return fraction === undefined ? grouped : `${grouped},${fraction}`;
}

function render() {
  const text = error ? "Ошибка" : format(input);
  resultElement.textContent = text;
  resultElement.dataset.size = text.length > 15 ? "small" : text.length > 10 ? "medium" : "large";
  expressionElement.textContent = expression || "\u00a0";
  messageElement.textContent = error;

  for (const button of buttons) {
    if (button.dataset.action !== "operator") continue;
    const selected = button.dataset.value === operator && replaceInput;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  }
}

function clear() {
  input = "0";
  firstOperand = null;
  operator = null;
  replaceInput = false;
  lastOperation = null;
  expression = "";
  error = "";
}

function showError(message) {
  error = message;
  firstOperand = null;
  operator = null;
  lastOperation = null;
  replaceInput = true;
}

function storeResult(value) {
  if (!Number.isFinite(value)) {
    showError("Результат слишком большой");
    return false;
  }

  // Keep everyday decimal calculations free of floating-point tails.
  input = String(Number(value.toPrecision(12)));
  return true;
}

function calculate(left, right, operation) {
  switch (operation) {
    case "+": return left + right;
    case "-": return left - right;
    case "*": return left * right;
    case "/":
      if (right === 0) {
        showError("На ноль делить нельзя");
        return null;
      }
      return left / right;
    default: return right;
  }
}

function enterDigit(digit) {
  if (error) clear();
  if (replaceInput || input.includes("e")) {
    input = digit;
    replaceInput = false;
  } else if (input.replace(/[-.]/g, "").length < 12) {
    input = input === "0" ? digit : input === "-0" ? `-${digit}` : input + digit;
  }
  if (!operator) expression = "";
  lastOperation = null;
}

function enterDecimal() {
  if (error) clear();
  if (replaceInput || input.includes("e")) {
    input = "0.";
    replaceInput = false;
  } else if (!input.includes(".") && !input.includes("e")) {
    input += ".";
  }
  if (!operator) expression = "";
  lastOperation = null;
}

function chooseOperator(nextOperator) {
  if (error) return;
  if (operator && !replaceInput) {
    const left = firstOperand;
    const previousOperator = operator;
    const right = Number(input);
    expression = `${format(left)} ${symbols[previousOperator]} ${format(input)} =`;
    const value = calculate(left, right, previousOperator);
    if (value === null || !storeResult(value)) return;
  }

  firstOperand = Number(input);
  operator = nextOperator;
  replaceInput = true;
  lastOperation = null;
  expression = `${format(input)} ${symbols[operator]}`;
}

function equals() {
  if (error || (!operator && !lastOperation)) return;
  const operation = operator || lastOperation.operator;
  const left = operator ? firstOperand : Number(input);
  const right = operator ? Number(input) : lastOperation.operand;
  expression = `${format(left)} ${symbols[operation]} ${format(right)} =`;

  const value = calculate(left, right, operation);
  if (value === null || !storeResult(value)) return;

  lastOperation = { operator: operation, operand: right };
  firstOperand = null;
  operator = null;
  replaceInput = true;
}

function percent() {
  if (error) return;
  const value = Number(input);
  // For example: 200 + 10 % = 220; 200 × 10 % = 20.
  const percentage = operator === "+" || operator === "-"
    ? firstOperand * (value / 100)
    : value / 100;
  if (!storeResult(percentage)) return;
  replaceInput = false;
  lastOperation = null;
  if (!operator) expression = `${format(value)} %`;
}

function changeSign() {
  if (error) return;
  input = input.startsWith("-") ? input.slice(1) : `-${input}`;
  replaceInput = false;
  lastOperation = null;
  if (!operator) expression = "";
}

function backspace() {
  if (error) {
    clear();
    return;
  }
  if (replaceInput && operator) return;
  input = input.includes("e") ? "0" : input.slice(0, -1);
  if (input === "" || input === "-") input = "0";
  replaceInput = false;
  lastOperation = null;
  if (!operator) expression = "";
}

function handleAction(action, value) {
  switch (action) {
    case "digit": enterDigit(value); break;
    case "decimal": enterDecimal(); break;
    case "operator": chooseOperator(value); break;
    case "equals": equals(); break;
    case "clear": clear(); break;
    case "sign": changeSign(); break;
    case "percent": percent(); break;
    case "backspace": backspace(); break;
  }
  render();
}

for (const button of buttons) {
  button.addEventListener("click", () => {
    handleAction(button.dataset.action, button.dataset.value);
  });
}

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.target.isContentEditable
    || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName)) return;

  const key = event.key;
  let action;
  let value;
  if (/^\d$/.test(key)) { action = "digit"; value = key; }
  else if (["+", "-", "*", "/"].includes(key)) { action = "operator"; value = key; }
  else if (key === "." || key === ",") action = "decimal";
  else if (key === "Enter" || key === "=") action = "equals";
  else if (key === "Escape" || key === "Delete") action = "clear";
  else if (key === "Backspace") action = "backspace";
  else if (key === "%") action = "percent";
  else return;

  event.preventDefault();
  handleAction(action, value);
  const button = buttons.find((item) => item.dataset.action === action
    && (value === undefined || item.dataset.value === value));
  if (button) {
    button.classList.add("is-pressed");
    window.setTimeout(() => button.classList.remove("is-pressed"), 120);
  }
});

render();
