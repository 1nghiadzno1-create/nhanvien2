import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, set, update, get } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

const firebaseConfig = {
    apiKey: "AIzaSyD-oPRRgeGfR3WrbjR7pUTpnbjNpU20Wa0",
    authDomain: "posmini-701b0.firebaseapp.com",
    databaseURL: "https://posmini-701b0-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "posmini-701b0",
    storageBucket: "posmini-701b0.appspot.com",
    messagingSenderId: "1066807592145",
    appId: "1:1066807592145:web:a3583ca77c288d82f431f0"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

let cart = {};
let currentOrderId = 1;

const barcodeInput = document.getElementById("barcodeInput");
const cartItemsEl = document.getElementById("cartItems");
const orderIdEl = document.getElementById("orderId");
const noteEl = document.getElementById("note");

// --- FACE RECOGNITION VARIABLES ---
let labeledFaceDescriptors = [];
let faceMatcher = null;
let currentCustomer = null;
let isCameraRunning = false;
let faceDetectionInterval = null;
let firstFaceDetectedTime = null;

// --- VOUCHER DYNAMIC CONFIG ---
let voucherConfig = null;

async function loadModels() {
    let modelPath = '../models';
    try {
        console.log("Attempting to load models from: " + modelPath);
        await faceapi.nets.tinyFaceDetector.loadFromUri(modelPath);
        await faceapi.nets.faceLandmark68Net.loadFromUri(modelPath);
        await faceapi.nets.faceRecognitionNet.loadFromUri(modelPath);
        console.log("Models loaded successfully from: " + modelPath);
    } catch (e) {
        console.warn("Failed to load models from " + modelPath + ", falling back to './models'...");
        modelPath = './models';
        try {
            await faceapi.nets.tinyFaceDetector.loadFromUri(modelPath);
            await faceapi.nets.faceLandmark68Net.loadFromUri(modelPath);
            await faceapi.nets.faceRecognitionNet.loadFromUri(modelPath);
            console.log("Models loaded successfully from fallback: " + modelPath);
        } catch (err) {
            console.error("Critical error: Could not load face-api models from any path!", err);
        }
    }
}

async function fetchCustomers() {
    const snap = await get(ref(db, "customers"));
    if (snap.exists()) {
        const data = snap.val();
        labeledFaceDescriptors = [];
        for (let id in data) {
            if (data[id].descriptor) {
                const descArray = new Float32Array(data[id].descriptor);
                labeledFaceDescriptors.push(new faceapi.LabeledFaceDescriptors(id, [descArray]));
            }
        }
        if (labeledFaceDescriptors.length > 0) {
            faceMatcher = new faceapi.FaceMatcher(labeledFaceDescriptors, 0.5);
        }
    }
}

async function startCameraAndRecognize() {
    if (isCameraRunning) return;
    isCameraRunning = true;
    document.getElementById('camera-container').classList.remove('hidden');
    document.getElementById('customerPanel').classList.remove('hidden');

    const video = document.getElementById('videoElement');
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        video.srcObject = stream;
    } catch (e) {
        console.error("Camera error:", e);
        document.getElementById('cameraStatus').innerText = "Lỗi Camera!";
        return;
    }

    video.addEventListener('play', () => {
        const canvas = document.getElementById('overlayCanvas');
        const displaySize = { width: video.videoWidth, height: video.videoHeight };
        faceapi.matchDimensions(canvas, displaySize);

        faceDetectionInterval = setInterval(async () => {
            if(currentCustomer) return; // Đã nhận diện xong

            const detections = await faceapi.detectSingleFace(video, new faceapi.TinyFaceDetectorOptions()).withFaceLandmarks().withFaceDescriptor();
            
            if (detections) {
                const resizedDetections = faceapi.resizeResults(detections, displaySize);
                canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
                faceapi.draw.drawDetections(canvas, resizedDetections);

                let matchLabel = "unknown";
                if (faceMatcher) {
                    const bestMatch = faceMatcher.findBestMatch(detections.descriptor);
                    if (bestMatch.distance < 0.5) {
                        matchLabel = bestMatch.label;
                    }
                }

                if (matchLabel !== "unknown") {
                    // Khách cũ: nhận diện được ngay lập tức
                    const custSnap = await get(ref(db, `customers/${matchLabel}`));
                    if (custSnap.exists()) {
                        const cData = custSnap.val();
                        currentCustomer = { id: matchLabel, totalSpent: cData.totalSpent || 0 };
                        document.getElementById('customerName').innerText = matchLabel;
                        document.getElementById('cameraStatus').innerText = `Nhận diện: ${matchLabel}`;
                        
                        checkVoucherCondition();
                        renderCart(); // Update UI if discount applies
                        firstFaceDetectedTime = null; // Reset bộ đếm
                    }
                } else {
                    // Chưa nhận dạng được (unknown)
                    if (firstFaceDetectedTime === null) {
                        firstFaceDetectedTime = Date.now();
                    }

                    const elapsedSeconds = (Date.now() - firstFaceDetectedTime) / 1000;
                    if (elapsedSeconds >= 5) {
                        // Đã quét 5 giây mà không khớp -> Đăng ký là khách hàng mới
                        const newId = "Khach_" + Math.floor(Math.random() * 9000 + 1000);
                        document.getElementById('cameraStatus').innerText = `Đã lưu khách mới: ${newId}`;
                        document.getElementById('customerName').innerText = newId;
                        
                        const descArray = Array.from(detections.descriptor);
                        currentCustomer = { id: newId, totalSpent: 0 };
                        await set(ref(db, `customers/${newId}`), {
                            descriptor: descArray,
                            totalSpent: 0
                        });
                        
                        labeledFaceDescriptors.push(new faceapi.LabeledFaceDescriptors(newId, [detections.descriptor]));
                        faceMatcher = new faceapi.FaceMatcher(labeledFaceDescriptors, 0.5);
                        firstFaceDetectedTime = null; // Reset bộ đếm
                    } else {
                        // Đang trong thời gian chờ nhận diện (dưới 5 giây)
                        const remaining = Math.ceil(5 - elapsedSeconds);
                        document.getElementById('cameraStatus').innerText = `Đang quét khuôn mặt... (Nhận dạng khách cũ trong ${remaining}s)`;
                    }
                }
            } else {
                // Không phát hiện khuôn mặt -> Reset bộ đếm thời gian
                firstFaceDetectedTime = null;
                document.getElementById('cameraStatus').innerText = "Đang quét khuôn mặt...";
            }
        }, 1000);
    });
}

function checkVoucherCondition() {
    const vInput = document.getElementById("voucherCodeInput");
    const vStatusEl = document.getElementById("voucherStatus");
    const enteredCode = (vInput && vInput.value) ? vInput.value.toString().trim().toUpperCase() : "";
    
    if (!voucherConfig || !voucherConfig.code) {
        if (vStatusEl) vStatusEl.innerText = "";
        const badge = document.getElementById('voucherBadge');
        if(badge) badge.classList.add('hidden');
        return;
    }

    const configCode = voucherConfig.code.toString().trim().toUpperCase();
    const parts = configCode.split(",");
    const baseCode = parts[0].trim();
    const applicableBarcodes = parts.slice(1).map(b => b.trim());

    if (enteredCode === "") {
        if (vStatusEl) vStatusEl.innerText = "";
        const badge = document.getElementById('voucherBadge');
        if(badge) badge.classList.add('hidden');
        return;
    }

    // Kiểm tra xem mã nhập vào có khớp với baseCode hoặc khớp toàn bộ configCode hay không
    if (enteredCode === baseCode || enteredCode === configCode) {
        if (!currentCustomer) {
            if (vStatusEl) {
                vStatusEl.innerText = "⚠️ Cần nhận diện khuôn mặt khách hàng!";
                vStatusEl.style.color = "#ff3333";
            }
            const badge = document.getElementById('voucherBadge');
            if(badge) badge.classList.add('hidden');
            return;
        }

        if (currentCustomer.totalSpent < voucherConfig.minSpent) {
            if (vStatusEl) {
                vStatusEl.innerText = `⚠️ Chi tiêu tích lũy (${currentCustomer.totalSpent.toLocaleString()}đ) chưa đạt tối thiểu (${voucherConfig.minSpent.toLocaleString()}đ)!`;
                vStatusEl.style.color = "#ff3333";
            }
            const badge = document.getElementById('voucherBadge');
            if(badge) badge.classList.add('hidden');
            return;
        }

        // Tính tổng tiền các sản phẩm áp dụng có trong giỏ hàng
        let applicableTotal = 0;
        let totalQty = 0;
        if (applicableBarcodes.length > 0) {
            for (let id in cart) {
                if (applicableBarcodes.includes(id)) {
                    applicableTotal += (Number(cart[id].price) || 0) * (Number(cart[id].qty) || 0);
                    totalQty += Number(cart[id].qty) || 0;
                }
            }
            if (applicableTotal === 0) {
                if (vStatusEl) {
                    vStatusEl.innerText = "⚠️ Giỏ hàng không chứa sản phẩm được áp dụng voucher VIP!";
                    vStatusEl.style.color = "#ff3333";
                }
                const badge = document.getElementById('voucherBadge');
                if(badge) badge.classList.add('hidden');
                return;
            }
        }

        // Tất cả điều kiện thỏa mãn
        if (vStatusEl) {
            if (applicableBarcodes.length > 0) {
                vStatusEl.innerText = `✅ Đã áp dụng VIP: Giảm ${voucherConfig.discountPercent}% cho ${totalQty} món áp dụng (${applicableTotal.toLocaleString()}đ)!`;
            } else {
                vStatusEl.innerText = `✅ Đã áp dụng VIP: Giảm ${voucherConfig.discountPercent}% cho toàn bộ đơn hàng!`;
            }
            vStatusEl.style.color = "#00ffcc";
        }

        document.getElementById('voucherBadge').innerText = `🎁 Giảm ${voucherConfig.discountPercent}%`;
        document.getElementById('voucherBadge').classList.remove('hidden');
    } else {
        if (vStatusEl) {
            vStatusEl.innerText = "⚠️ Mã voucher không chính xác!";
            vStatusEl.style.color = "#ff3333";
        }
        const badge = document.getElementById('voucherBadge');
        if(badge) badge.classList.add('hidden');
    }
}

function stopCamera() {
    if (!isCameraRunning) return;
    isCameraRunning = false;
    if (faceDetectionInterval) clearInterval(faceDetectionInterval);
    const video = document.getElementById('videoElement');
    if (video.srcObject) {
        video.srcObject.getTracks().forEach(track => track.stop());
    }
    document.getElementById('camera-container').classList.add('hidden');
    document.getElementById('customerPanel').classList.add('hidden');
    document.getElementById('voucherBadge').classList.add('hidden');
    document.getElementById('customerName').innerText = "Đang nhận diện...";
    
    // Clear canvas
    const canvas = document.getElementById('overlayCanvas');
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    currentCustomer = null;
    firstFaceDetectedTime = null;
}
// --- END FACE RECOGNITION ---

async function init() {
    const snap = await get(ref(db, "currentOrderId"));
    currentOrderId = snap.exists() ? snap.val() : 1;
    orderIdEl.innerText = currentOrderId;

    const orderSnap = await get(ref(db, `orders/${currentOrderId}`));
    if(orderSnap.exists() && orderSnap.val().items) {
        cart = orderSnap.val().items;
        renderCart();
    }
    barcodeInput.focus();

    await loadModels();
    await fetchCustomers();

    // Fetch cấu hình Voucher động
    const vSnap = await get(ref(db, "settings/voucher"));
    if(vSnap.exists()) {
        voucherConfig = vSnap.val();
    }

    // Lắng nghe sự kiện gõ mã Voucher để update giỏ hàng ngay lập tức
    const voucherInput = document.getElementById("voucherCodeInput");
    if(voucherInput) {
        voucherInput.addEventListener("input", () => {
            checkVoucherCondition();
            renderCart();
        });
    }
}

window.addItem = async (id, name, price, stock) => {
    if (!isCameraRunning) {
        startCameraAndRecognize();
    }

    let currentQtyInCart = cart[id] ? cart[id].qty : 0;

    if (currentQtyInCart + 1 > stock) {
        alert(`❌ Không thể thêm! Sản phẩm "${name}" chỉ còn ${stock} món trong kho.`);
        return;
    }

    if(!cart[id]) {
        cart[id] = { name: name, price: price, qty: 1 };
    } else {
        cart[id].qty++;
    }
    renderCart();
    await set(ref(db, `orders/${currentOrderId}/items`), cart);
};

window.changeQty = async (id, d) => {
    if (d > 0) {
        const pSnap = await get(ref(db, `products/${id}`));
        if (pSnap.exists()) {
            const stock = pSnap.val().stock || 0;
            if (cart[id].qty + 1 > stock) {
                alert(`❌ Trong kho chỉ còn ${stock} sản phẩm!`);
                return;
            }
        }
    }

    cart[id].qty += d;
    if(cart[id].qty <= 0) delete cart[id];
    renderCart();
    if (Object.keys(cart).length === 0) {
        await set(ref(db, `orders/${currentOrderId}/items`), null);
    } else {
        await set(ref(db, `orders/${currentOrderId}/items`), cart);
    }
};

function renderCart() {
    console.log("Đang render giỏ hàng:", cart);
    let html = "";
    let total = 0;
    
    for(let id in cart) {
        let item = cart[id];
        let lineTotal = (Number(item.price) || 0) * (Number(item.qty) || 0);
        total += lineTotal;
        html += `
            <div class="cart-item">
                <div>
                    <div style="font-weight:bold">${item.name || "Sản phẩm"}</div>
                    <div style="color:#ffcc00">${lineTotal.toLocaleString()}đ</div>
                </div>
                <div class="qty-controls">
                    <button onclick="changeQty('${id}',-1)">-</button>
                    <span style="margin:0 15px">${item.qty}</span>
                    <button onclick="changeQty('${id}',1)">+</button>
                </div>
            </div>`;
    }
    
    cartItemsEl.innerHTML = html;

    let finalTotal = total;
    let discountHtml = "";

    const vInput = document.getElementById("voucherCodeInput");
    const enteredCode = (vInput && vInput.value) ? vInput.value.toString().trim().toUpperCase() : "";

    if (voucherConfig && voucherConfig.code && currentCustomer && currentCustomer.totalSpent >= voucherConfig.minSpent) {
        const configCode = voucherConfig.code.toString().trim().toUpperCase();
        const parts = configCode.split(",");
        const baseCode = parts[0].trim();
        const applicableBarcodes = parts.slice(1).map(b => b.trim());

        if ((enteredCode === baseCode || enteredCode === configCode) && configCode !== "") {
            let applicableTotal = 0;
            if (applicableBarcodes.length > 0) {
                for (let id in cart) {
                    if (applicableBarcodes.includes(id)) {
                        applicableTotal += (Number(cart[id].price) || 0) * (Number(cart[id].qty) || 0);
                    }
                }
            } else {
                applicableTotal = total;
            }

            if (applicableTotal > 0) {
                let discountAmount = applicableTotal * (voucherConfig.discountPercent / 100);
                if (discountAmount > voucherConfig.maxDiscount) {
                    discountAmount = voucherConfig.maxDiscount;
                }
                finalTotal = total - discountAmount;
                discountHtml = `<div class="discount-row">Mã ${baseCode} (Giảm ${voucherConfig.discountPercent}% trên ${applicableTotal.toLocaleString()}đ): -${discountAmount.toLocaleString()}đ</div>`;
            }
        }
    }

    const totalContainer = document.querySelector('.total');
    if (totalContainer) {
        totalContainer.innerHTML = `
            <div style="width: 100%;">
                <div style="display:flex; justify-content:space-between; margin-bottom:5px;">
                    <span>Tổng hóa đơn:</span>
                    <span>${total.toLocaleString()}đ</span>
                </div>
                ${discountHtml}
                <div style="display:flex; justify-content:space-between; margin-top:10px; font-size:28px; color:#fff;">
                    <span>Thanh toán:</span>
                    <span style="color:#ffcc00">${finalTotal.toLocaleString()}đ</span>
                </div>
            </div>
        `;
    }
}

barcodeInput.addEventListener("keypress", async (e) => {
    if(e.key === "Enter") {
        const val = barcodeInput.value.trim();
        if(!val) return;

        try {
            const productSnap = await get(ref(db, 'products/' + val));
            if(productSnap.exists()) {
                const product = productSnap.val();
                window.addItem(val, product.name, product.price, product.stock || 0);
            } else {
                alert("Sản phẩm không tồn tại!");
            }
        } catch (error) {
            console.error(error);
        }
        barcodeInput.value = "";
    }
});

window.checkout = async () => {
    if(Object.keys(cart).length === 0) return;

    // Mở cửa sổ in ngay lập tức để không bị trình duyệt chặn (popup blocker) do các lệnh await
    const printWindow = window.open('', '_blank', 'width=400,height=600');
    if (printWindow) {
        printWindow.document.write('<html><body style="font-family:monospace; padding:20px;"><h3>Đang xử lý đơn hàng...</h3></body></html>');
    }

    try {
        let rawTotalNum = 0;
        for(let id in cart) {
            rawTotalNum += (cart[id].price * cart[id].qty);
        }
        
        let finalTotal = rawTotalNum;
        let discountApplied = false;
        let finalDiscountPercent = 0;
        let finalDiscountAmount = 0;

        const vInputForCheck = document.getElementById("voucherCodeInput");
        const enteredCode = (vInputForCheck && vInputForCheck.value) ? vInputForCheck.value.toString().trim().toUpperCase() : "";

        if (voucherConfig && voucherConfig.code && currentCustomer && currentCustomer.totalSpent >= voucherConfig.minSpent && enteredCode !== "") {
            const configCode = voucherConfig.code.toString().trim().toUpperCase();
            const parts = configCode.split(",");
            const baseCode = parts[0].trim();
            const applicableBarcodes = parts.slice(1).map(b => b.trim());

            if (enteredCode === baseCode || enteredCode === configCode) {
                let applicableTotal = 0;
                if (applicableBarcodes.length > 0) {
                    for (let id in cart) {
                        if (applicableBarcodes.includes(id)) {
                            applicableTotal += (Number(cart[id].price) || 0) * (Number(cart[id].qty) || 0);
                        }
                    }
                } else {
                    applicableTotal = rawTotalNum;
                }

                if (applicableTotal > 0) {
                    finalDiscountAmount = applicableTotal * (voucherConfig.discountPercent / 100);
                    if (finalDiscountAmount > voucherConfig.maxDiscount) {
                        finalDiscountAmount = voucherConfig.maxDiscount;
                    }
                    finalTotal = rawTotalNum - finalDiscountAmount;
                    finalDiscountPercent = voucherConfig.discountPercent;
                    discountApplied = true;
                }
            }
        }

        const today = new Date();
        const dateStr = today.getFullYear() + '-' + 
                        String(today.getMonth() + 1).padStart(2, '0') + '-' + 
                        String(today.getDate()).padStart(2, '0');

        // 1. Lưu đơn hàng
        await update(ref(db, `orders/${currentOrderId}`), {
            status: "da_nhan_tien",
            paidAt: new Date().toLocaleString(),
            date: dateStr,
            note: noteEl.value,
            customerId: currentCustomer ? currentCustomer.id : null,
            discountPercent: finalDiscountPercent,
            discountAmount: finalDiscountAmount,
            voucherCode: discountApplied ? voucherConfig.code.split(',')[0].trim() : null,
            rawTotal: rawTotalNum,
            total: finalTotal
        });

        // Cập nhật điểm/tiền cho khách hàng
        let willGetVoucher = false;
        if (currentCustomer) {
            let newTotalSpent = currentCustomer.totalSpent + finalTotal;
            
            if (discountApplied) {
                // Nếu ĐÃ DÙNG VOUCHER ở đơn này -> Reset tích luỹ về 0 và reset cờ nhận mã
                await update(ref(db, `customers/${currentCustomer.id}`), {
                    totalSpent: 0,
                    hasReceivedVoucher: false
                });
            } else {
                // Fetch lại để lấy cờ hasReceivedVoucher mới nhất từ database
                const cSnap = await get(ref(db, `customers/${currentCustomer.id}`));
                let hasRec = false;
                if (cSnap.exists()) {
                    hasRec = cSnap.val().hasReceivedVoucher || false;
                }

                // Nếu CHƯA DÙNG VOUCHER -> Kiểm tra xem đơn này có đẩy tổng lên đủ điều kiện chưa VÀ CHƯA TỪNG IN MÃ
                if (voucherConfig && newTotalSpent >= voucherConfig.minSpent && !hasRec) {
                    willGetVoucher = true;
                    await update(ref(db, `customers/${currentCustomer.id}`), {
                        totalSpent: newTotalSpent,
                        hasReceivedVoucher: true
                    });
                } else {
                    await update(ref(db, `customers/${currentCustomer.id}`), {
                        totalSpent: newTotalSpent
                    });
                }
            }
        }

        // 2. Trừ tồn kho
        for (let id in cart) {
            const itemQty = cart[id].qty;
            const productRef = ref(db, `products/${id}`);
            const pSnap = await get(productRef);
            if (pSnap.exists()) {
                let currentStock = pSnap.val().stock || 0;
                let newStock = Math.max(0, currentStock - itemQty);
                await update(productRef, { stock: newStock });
            }
        }

        if (printWindow) {
            printBillIntoWindow(printWindow, rawTotalNum, finalTotal, discountApplied, willGetVoucher);
        }

        stopCamera();

        currentOrderId++;
        await set(ref(db, "currentOrderId"), currentOrderId);
        cart = {}; 
        noteEl.value = ""; 
        const vInput = document.getElementById("voucherCodeInput");
        if(vInput) vInput.value = "";
        
        renderCart(); 
        orderIdEl.innerText = currentOrderId;
        barcodeInput.focus();

    } catch (error) {
        console.error("Lỗi khi thanh toán:", error);
        if (printWindow) {
            printWindow.document.write('<h3 style="color:red">Lỗi trong quá trình thanh toán. Vui lòng kiểm tra console.</h3>');
        }
        alert("Có lỗi xảy ra khi thanh toán! Đã ghi log ra console.");
    }
};

function printBillIntoWindow(printWindow, rawTotal, finalTotal, discountApplied, willGetVoucher) {
    let billHTML = `
    <html>
    <body style="font-family:monospace; width:300px;">
        <h2 style="text-align:center">MINI STORE</h2>
        <hr>
        <p>Hóa đơn: #${currentOrderId}</p>
        <p>Ngày: ${new Date().toLocaleString()}</p>
        ${currentCustomer ? `<p>Khách hàng: ${currentCustomer.id}</p>` : ''}
        <hr>
    `;

    for (let id in cart) {
        let item = cart[id];
        billHTML += `<p>${item.name} x${item.qty}: ${(item.price * item.qty).toLocaleString()}đ</p>`;
    }

    billHTML += `<hr><p>Cộng: ${rawTotal.toLocaleString()}đ</p>`;
    
    if (discountApplied && voucherConfig && voucherConfig.code) {
        const baseCode = voucherConfig.code.split(',')[0].trim();
        billHTML += `<p>Voucher ${baseCode} (-${voucherConfig.discountPercent}%): -${(rawTotal - finalTotal).toLocaleString()}đ</p>`;
    }

    billHTML += `
        <h3>TỔNG: ${finalTotal.toLocaleString()}đ</h3>
        <p style="text-align:center">Cảm ơn quý khách!</p>
    `;

    if (willGetVoucher && voucherConfig && voucherConfig.code) {
        const baseCode = voucherConfig.code.split(',')[0].trim();
        billHTML += `
        <div style="border-top:1px dashed #000; padding-top:15px; margin-top:15px; text-align:center;">
            <strong style="font-size:16px;">🎁 CHÚC MỪNG!</strong><br>
            Bạn đã tích đủ ${voucherConfig.minSpent.toLocaleString()}đ.<br>
            Lần sau hãy mang bill này và đọc mã <strong>${baseCode}</strong> để được giảm ${voucherConfig.discountPercent}% nhé!
        </div>
        `;
    }

    billHTML += `
    </body>
    </html>`;

    printWindow.document.open();
    printWindow.document.write(billHTML);
    printWindow.document.close();
    setTimeout(() => { printWindow.print(); }, 250);
}

document.addEventListener("keydown", (e) => {
    if (e.key === "F9") {
        e.preventDefault();
        window.checkout();
    }
});

init();