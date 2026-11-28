const admin = require('firebase-admin');
const db = admin.firestore();

// Get certificates for user
exports.getUserCertificates = async (req, res) => {
    try {
        const userEmail = req.query.user_email || req.user.email;
        if (!userEmail) return res.status(400).json({ message: 'User email is required' });

        const snapshot = await db.collection('certificates')
            .where('user_email', '==', userEmail)
            .get();

        const certificates = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        // We can sort them by issued_at on the client or here
        // Firebase timestamps need to be converted to dates
        certificates.sort((a, b) => {
            const timeA = a.issued_at ? a.issued_at.toMillis() : 0;
            const timeB = b.issued_at ? b.issued_at.toMillis() : 0;
            return timeB - timeA;
        });

        res.status(200).json(certificates);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// Generate an achievement (certificate / portfolio credit)
// Invoked when user completes a course or project
exports.issueCertificate = async (req, res) => {
    try {
        const { user_email, type, reference_id, title, description, skills, instructorName, designation } = req.body;
        
        if (!user_email || !type || !reference_id || !title) {
             return res.status(400).json({ message: 'Missing required fields' });
        }
        if (type === 'course') {
            const course = await db.collection('courses').doc(reference_id).get();
            if (!course.exists) return res.status(404).json({ message: 'Course not found' });
            const codingChapters = (course.data().modules || []).flatMap(module => module.chapters || [])
                .filter(chapter => chapter.content?.codingAssessment);
            if (codingChapters.length) {
                if (user_email !== req.user.email) return res.status(403).json({ message: 'You can only claim your own course certificate.' });
                const attempts = await Promise.all(codingChapters.map(chapter => db.collection('courses').doc(reference_id)
                    .collection('codingAssessments').doc(chapter.id).collection('submissions').doc(req.user.uid).get()));
                if (attempts.some((attempt, i) => !attempt.exists || !attempt.data().passed ||
                    attempt.data().revision !== codingChapters[i].content.codingAssessment.revision))
                    return res.status(403).json({ message: 'Pass every coding assessment before claiming this certificate.' });
            }
        }

        // Prevent duplicates for the same user and reference
        const existsSnapshot = await db.collection('certificates')
            .where('user_email', '==', user_email)
            .where('reference_id', '==', reference_id)
            .get();

        if (!existsSnapshot.empty) {
            return res.status(200).json({ 
                message: 'Certificate already issued', 
                id: existsSnapshot.docs[0].id, 
                ...existsSnapshot.docs[0].data() 
            });
        }

        const newCert = {
            user_email,
            userName: req.body.userName || '', // Store the name snapshot
            type, // 'course' or 'project'
            reference_id, // course_id or project_id
            title,
            description: description || '',
            skills: skills || [],
            instructorName: instructorName || '',
            designation: designation || '',
            issued_at: admin.firestore.FieldValue.serverTimestamp(),
        };

        const docRef = await db.collection('certificates').add(newCert);

        // Award points to the user
        const userId = req.user.uid;
        const pointsRef = db.collection('userpointss').doc(userId);
        
        const pointsUpdate = {
            total_points: admin.firestore.FieldValue.increment(100),
            user_email: user_email,
            user_name: req.body.userName || user_email,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        };

        if (type === 'course') {
            pointsUpdate.course_points = admin.firestore.FieldValue.increment(100);
        } else if (type === 'project') {
            pointsUpdate.project_points = admin.firestore.FieldValue.increment(100);
        }

        await pointsRef.set(pointsUpdate, { merge: true });

        res.status(201).json({ id: docRef.id, ...newCert, message: 'Certificate successfully issued' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
