// Deliberately bad code for checking that SonarQube issues show up on these XML lines.
// Each line marked "expect" should be flagged, if that rule is active in your quality profile.
var basket = Basket.findById(basketId);
var items = basket.getItemsByType('FRUIT') || [];

// expect S1854 (dead store): the 0 is overwritten before it is ever read
var total = 0;
total = items.length;

// expect S1481 (unused local variable)
var unusedCounter = 42;

// expect S1764 (identical expressions on both sides of an operator)
if (basket.status == basket.status) {
    log('always true');
}

// expect S3923 (all branches of the conditional are identical)
if (total > 10) {
    log('many');
}

log('total: ' + total);

// expect S1871 (two branches with the same implementation)
if (total === 1) {
    log('one item');
    total = total + 1;
} else if (total === 2) {
    log('one item');
    total = total + 1;
}

// expect S2871 (sort() without a compare function sorts numbers as strings)
var sizes = [10, 2, 33, 4];
sizes.sort();

// expect S1121 (assignment inside a condition)
var current;
if ((current = items[0])) {
    log(current);
}

// expect S2757 ("=+" instead of "+=")
var retries = 0;
retries = +1;

// expect S4143 (element overwritten before it was used)
var names = [];
names[0] = 'first';
names[0] = 'second';

// expect S3403 (strict equality between a number and a string is always false)
if (total === '0') {
    log('empty');
}

// expect S1186 (empty function)
function onCancel() {}

// expect S1172 (unused function parameter "unusedFlag")
function formatItem(item, unusedFlag) {
    return item.name + ' x' + item.quantity;
}

// expect S1143 (return inside finally swallows the exception)
function safeSave(item) {
    try {
        item.save();
    } finally {
        return true;
    }
}

function log(message) {
    return message;
}

onCancel();
safeSave(items[0]);
log(formatItem(items[0], true) + sizes + names + retries);

return JSON.stringify({ value: 'SUCCESS' });
